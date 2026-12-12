import {createHmac, randomBytes, timingSafeEqual} from "node:crypto";
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {checkSignature, core, MeshWallet, output, TxBuilder, validity, type DataSignature, type UTxO} from "@meshsdk/core";
import {Demeter} from "./demeter.js";
import {isStableCurrency, tokenUnits, type Currency} from "./meetup-currency.js";
import {UserError, walletAddress} from "./preprod.js";

type Choice = Currency | "pack";
const day=86400000, lifetime=240000, dailyLimit=20, ada=1_000_000n, drop=50n*ada;
const stablecoins=Object.keys(tokenUnits) as (keyof typeof tokenUnits)[];
const unitsFor=(choice:Choice)=>choice==="pack"?stablecoins:choice==="tADA"?[]:[choice];
type Receipt={owner:string;choice:Choice;hash:string;created:number;confirmed:boolean;accepted:boolean;inputs:UTxO["input"][]};
type Proof={key:string;signature:string};
function requireClaim(ok:unknown,message:string):asserts ok {if(!ok)throw new UserError(message);}
function validateChoice(value:unknown):asserts value is Choice {
  requireClaim(value==="pack"||value==="tADA"||isStableCurrency(value),"Select a supported faucet asset.");
}

// Single writer on the pilot's persistent Railway volume. The signing key belongs
// only to this dispenser. No Settings, host or guest key is loaded here.
export class Faucet {
  private wallet:MeshWallet;
  private initialized:Promise<void>;
  private journal:string;
  private key=randomBytes(32);
  private busy=false;
  private cache?:{at:number;result:Promise<UTxO[]>};
  constructor(private provider:Demeter,dir:string) {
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
  private stock(rows:UTxO[]){
    const amounts=new Map<string,bigint>();
    for(const row of rows)for(const asset of row.output.amount)
      amounts.set(asset.unit,(amounts.get(asset.unit)??0n)+BigInt(asset.quantity));
    const tADA=(amounts.get("lovelace")??0n)>=17n*ada;
    const available:Record<Choice,boolean>={tADA,tUSDM:false,tUSDCx:false,tiUSD:false,pack:false};
    for(const name of stablecoins)available[name]=tADA && (amounts.get(tokenUnits[name])??0n)>=drop;
    available.pack=stablecoins.every(name=>available[name]);
    const balances={tADA:String(amounts.get("lovelace")??0n),...Object.fromEntries(
      stablecoins.map(name=>[name,String(amounts.get(tokenUnits[name])??0n)]))};
    return {available,balances};
  }
  async status() {
    const address=await this.address();
    try{return {address,...this.stock(await this.inventory()),known:true};}
    catch{return {address,...this.stock([]),known:false};}
  }
  private payload(address:string,choice:Choice,until:number) {
    return `Pledge Preprod faucet\nReceive 15 test ADA${unitsFor(choice).map(c=>" + 50 "+c).join("")}\nTo: ${address}\nExpires: ${until}`;
  }
  private mac(payload:string){return createHmac("sha256",this.key).update(payload).digest();}
  challenge(hex:string,choice:unknown) {
    validateChoice(choice);
    const address=walletAddress(hex);
    const expires=Date.now()+lifetime,payload=this.payload(address,choice,expires);
    return {expires,payload:Buffer.from(payload).toString("hex"),ticket:this.mac(payload).toString("hex")};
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
  async claim(hex:string,choice:unknown,expires:number,ticket:string,signature:Proof) {
    validateChoice(choice);
    const address=walletAddress(hex), now=Date.now();
    const payload=this.payload(address,choice,expires);
    requireClaim(Number.isSafeInteger(expires)&&expires>=now&&expires<=now+lifetime&&
      typeof ticket==="string"&&/^[a-f0-9]{64}$/.test(ticket)&&timingSafeEqual(this.mac(payload),Buffer.from(ticket,"hex")),
      "The faucet request expired. Request your funds again.");
    requireClaim(signature && [signature.key,signature.signature].every(s=>typeof s==="string"&&/^[a-f0-9]+$/i.test(s)&&s.length<=4096),
      "Approve the faucet message in the receiving wallet.");
    const owner=hex.slice(2,58).toLowerCase();
    // Verify the exact payment key, including for a base address with a stake credential.
    requireClaim(await checkSignature(payload,signature as DataSignature,walletAddress("60"+owner)).catch(()=>false),
      "The faucet signature does not match the receiving wallet.");
    requireClaim(!this.busy,"Another claim is processing. Try again in a moment.");
    this.busy=true;
    try {
      const previous=await this.receipt(hex);
      if(previous)return {...previous,repeat:true};
      const recent=this.receipts().filter(r=>now-r.created<day);
      requireClaim(recent.length<dailyLimit,"The daily faucet allowance has been reached. Try tomorrow.");
      const last=recent.at(-1);
      if(last&&!last.confirmed && now-last.created<lifetime+60000){
        requireClaim(await this.observed(last),"The previous faucet transaction is confirming. Try again shortly.");
        last.confirmed=true;
        this.save(recent);
      }
      const from=await this.address();
      requireClaim(from!==address,"Use your own receiving wallet.");
      const utxos=await this.inventory(true);
      requireClaim(this.stock(utxos).available[choice],"This selection needs a refill. Choose an available asset or check back later.");
      const value:Record<string,bigint>={lovelace:3n*ada};
      for(const name of unitsFor(choice))value[tokenUnits[name]]=drop;
      const builder=new TxBuilder({network:"preprod",provider:this.provider});
      const built=await builder.build([output({address,value}),output({address,value:{lovelace:5n*ada}}),
        output({address,value:{lovelace:7n*ada}}),validity({from:now-60000,until:now+lifetime})],
        {payer:{getUtxos:async()=>utxos,getChangeAddress:async()=>from}});
      const signed=await this.wallet.signTx(built.tx,false,true);
      const transaction=core.Transaction.fromCbor(signed as never);
      const hash=transaction.getId();
      const inputs=transaction.body().inputs().values().map(i=>({txHash:String(i.transactionId()),outputIndex:Number(i.index())}));
      // Persist before delivery. A timeout or restart can never pay this wallet twice.
      const row={owner,choice,created:now,hash,confirmed:false,accepted:false,inputs};
      this.save([...recent,row]);
      this.cache=undefined;
      try {row.accepted=(await this.provider.submitTx(signed))===hash;} catch { /* Reconcile against the chain. */ }
      const records=this.receipts();
      const current=records.find(r=>r.hash===hash);
      if(current){current.accepted=row.accepted;this.save(records);}
      return {hash,confirmed:false,accepted:row.accepted,next:now+day,repeat:false};
    } finally {this.busy=false;}
  }
}
