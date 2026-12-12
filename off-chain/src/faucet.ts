import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {core, deserializeAddress, MeshWallet, mint, output, resolveNativeScriptHash, TxBuilder, validity, type UTxO} from "@meshsdk/core";
import {Demeter,LedgerRejection} from "./demeter.js";
import {demoAssetNames,demoPolicyId} from "./meetup-currency.js";
import {UserError, walletAddress} from "./preprod.js";

const day=86400000, lifetime=240000, dailyLimit=20, ada=1_000_000n, drop=50n*ada;
// Keep collateral and the full 10 tADA seat plus fees in distinct ADA-only outputs.
const tokenAda=2n*ada, collateralAda=5n*ada, spendingAda=14n*ada;
const minimumStock=tokenAda+collateralAda+spendingAda+2n*ada;
type Receipt={owner:string;hash:string;created:number;confirmed:boolean;accepted:boolean;inputs:UTxO["input"][]};
function requireClaim(ok:unknown,message:string):asserts ok {if(!ok)throw new UserError(message);}

// Single writer on the pilot's persistent Railway volume. The signing key belongs
// only to this dispenser. No Settings, host or guest key is loaded here.
export class Faucet {
  private wallet:MeshWallet;
  private initialized:Promise<void>;
  private journal:string;
  private busy=false;
  private cache?:{at:number;result:Promise<UTxO[]>};
  constructor(private provider:Demeter,dir:string,private packPolicy:string=demoPolicyId) {
    mkdirSync(dir,{recursive:true,mode:0o700});
    const keyFile=join(dir,"dispenser.skey");
    if(!existsSync(keyFile)) {
      writeFileSync(keyFile,JSON.stringify(MeshWallet.brew()),{flag:"wx",mode:0o600,flush:true});
    }
    this.wallet=new MeshWallet({networkId:0,key:{type:"mnemonic",words:JSON.parse(readFileSync(keyFile,"utf8"))}});
    this.initialized=this.wallet.init();
    this.journal=join(dir,"claims.json");
  }
  private receipts():Receipt[]{return existsSync(this.journal)?JSON.parse(readFileSync(this.journal,"utf8")):[];}
  private save(rows:Receipt[]){
    writeFileSync(this.journal+".tmp",JSON.stringify(rows),{mode:0o600,flush:true});
    renameSync(this.journal+".tmp",this.journal);
  }
  async address(){await this.initialized;return this.wallet.getChangeAddress();}
  private async inventory(fresh=false){
    const address=await this.address();
    if(fresh||!this.cache||Date.now()-this.cache.at>15000){
      this.cache={at:Date.now(),result:this.provider.fetchAddressUTxOs(address)};
    }
    return this.cache.result;
  }
  private nativePolicy(address:string) {
    const script={type:"sig" as const,keyHash:deserializeAddress(address).pubKeyHash};
    return resolveNativeScriptHash(script)===this.packPolicy?script:undefined;
  }
  private stock(rows:UTxO[],address:string){
    const amounts=new Map<string,bigint>();
    for(const row of rows)for(const asset of row.output.amount)
      amounts.set(asset.unit,(amounts.get(asset.unit)??0n)+BigInt(asset.quantity));
    const tADA=(amounts.get("lovelace")??0n)>=minimumStock;
    const canMint=!!this.nativePolicy(address);
    const sufficientTokens=Object.values(demoAssetNames).every(name=>(amounts.get(this.packPolicy+name)??0n)>=drop);
    return {available:{pack:tADA && (canMint || sufficientTokens)},canMint,balances:{tADA:String(amounts.get("lovelace")??0n)}};
  }
  async status() {
    const address=await this.address();
    try{return {address,...this.stock(await this.inventory(),address),known:true};}
    catch{return {address,...this.stock([],address),known:false};}
  }
  private async observed(row:Receipt){
    return row.confirmed || (await this.provider.byRef([0,1,2,3].map(outputIndex=>({txHash:row.hash,outputIndex})))).length>0;
  }
  private async reconcile(row:Receipt) {
    if(row.confirmed)return row;
    // Only release an uncertain reservation after its validity interval has ended
    // on chain and every original input is still unspent.
    let expired=false;
    if(await this.observed(row))row.confirmed=true;
    else if(Date.now()>row.created+lifetime+60000){
      const tip=await this.provider.get("blocks/latest");
      if(Number(tip.time)*1000>row.created+lifetime){
        expired=(await this.provider.byRef(row.inputs)).length===row.inputs.length;
      }
    }
    if(row.confirmed || expired){
      const records=this.receipts().filter(r=>!expired || r.hash!==row.hash);
      const current=records.find(r=>r.hash===row.hash);
      if(current)current.confirmed=row.confirmed;
      this.save(records);
    }
    return expired?null:row;
  }
  async receipt(hex:string) {
    walletAddress(hex);
    const last=this.receipts().reverse().find(r=>r.owner===hex.slice(2,58).toLowerCase() && Date.now()-r.created<day);
    const row=last && await this.reconcile(last);
    return row?{hash:row.hash,confirmed:row.confirmed,accepted:row.accepted,next:row.created+day}:null;
  }
  async claim(hex:string) {
    const address=walletAddress(hex), now=Date.now();
    const owner=hex.slice(2,58).toLowerCase();
    requireClaim(!this.busy,"Another claim is processing. Try again in a moment.");
    this.busy=true;
    try {
      const previous=await this.receipt(hex);
      if(previous)return {...previous,repeat:true};
      const last=this.receipts().filter(r=>now-r.created<day).at(-1);
      if(last && !last.confirmed) {
        const pending=await this.reconcile(last);
        requireClaim(!pending || pending.confirmed,"The previous claim is confirming. Try again shortly.");
      }
      requireClaim(this.receipts().filter(r=>now-r.created<day).length<dailyLimit,"The daily faucet allowance has been reached. Try tomorrow.");
      const from=await this.address();
      requireClaim(core.Address.fromBech32(from).toBytes().slice(2,58)!==owner,"Use your own receiving wallet.");
      const utxos=await this.inventory(true);
      requireClaim(this.stock(utxos,from).available.pack,"The faucet is awaiting a refill. Check back shortly.");
      const value:Record<string,bigint>={lovelace:tokenAda};
      const assets:Record<string,bigint>={};
      for(const name of Object.values(demoAssetNames)){
        assets[name]=drop;
        value[this.packPolicy+name]=drop;
      }
      const script=this.nativePolicy(from);
      const emission=script?[mint.native({script,assets})]:[];
      const builder=new TxBuilder({network:"preprod",provider:this.provider});
      const built=await builder.build([...emission,output({address,value}),output({address,value:{lovelace:collateralAda}}),
        output({address,value:{lovelace:spendingAda}}),validity({from:now-60000,until:now+lifetime})],
        {payer:{getUtxos:async()=>utxos,getChangeAddress:async()=>from}});
      const signed=await this.wallet.signTx(built.tx,false,true);
      const transaction=core.Transaction.fromCbor(signed as never);
      const hash=transaction.getId();
      const inputs=transaction.body().inputs().values().map(i=>({txHash:String(i.transactionId()),outputIndex:Number(i.index())}));
      // Persist before delivery. A timeout or restart can never pay this wallet twice.
      const row={owner,created:now,hash,confirmed:false,accepted:false,inputs};
      this.save([...this.receipts().filter(r=>now-r.created<day),row]);
      this.cache=undefined;
      try {row.accepted=(await this.provider.submitTx(signed))===hash;} catch(error) {
        if(error instanceof LedgerRejection){
          this.save(this.receipts().filter(r=>r.hash!==hash));
          throw new UserError(error.message+" Your claim is still available.");
        }
        // An interrupted response is ambiguous. Keep the receipt and reconcile on chain.
      }
      const records=this.receipts();
      const current=records.find(r=>r.hash===hash);
      if(current){current.accepted=row.accepted;this.save(records);}
      return {hash,confirmed:false,accepted:row.accepted,next:now+day,repeat:false};
    } finally {this.busy=false;}
  }
}
