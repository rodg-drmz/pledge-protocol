import {Faucet} from "./faucet.js";
import {demoAssetNames,demoPolicyId,tUsdmUnit,tokenUnits} from "./meetup-currency.js";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {afterEach,describe,it,expect,vi} from "vitest";
import {core,DEFAULT_PROTOCOL_PARAMETERS,DEFAULT_V1_COST_MODEL_LIST,DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,resolveNativeScriptHash,deserializeAddress,mConStr0,mConStr1,MeshWallet,serializeData,TxBuilder,type UTxO} from "@meshsdk/core";
import {Demeter,LedgerRejection} from "./demeter.js";
import {hasBundledBlueprint} from "./contract.js";
import {maxCapacity,minCapacity} from "./match.js";
import {Pilot,StaleMeetupReview,scriptFor,walletAddress} from "./preprod.js";

function testLedger(dir:string){
  const snapshot=process.env.PLEDGE_TEST_LEDGER_PARAMETERS;
  const params=snapshot?JSON.parse(readFileSync(snapshot,"utf8")):undefined;
  const protocol=params?.protocol??DEFAULT_PROTOCOL_PARAMETERS;
  vi.useFakeTimers({toFake:["Date"]});
  const provider=new Demeter("preprod","stub");
  const rows:UTxO[]=[];
  const ref=(i:UTxO["input"])=>i.txHash+"#"+i.outputIndex;
  provider.get=async()=>({time:Math.floor(Date.now()/1000),slot:0});
  provider.fetchCostModels=async()=>params?.models??[DEFAULT_V1_COST_MODEL_LIST,DEFAULT_V2_COST_MODEL_LIST,DEFAULT_V3_COST_MODEL_LIST];
  provider.fetchProtocolParameters=async()=>protocol;
  provider.byRef=async refs=>rows.filter(r=>refs.some(x=>ref(r.input)===ref(x)));
  provider.fetchAddressUTxOs=async (a,asset)=>rows.filter(r=>r.output.address===a&&(!asset||r.output.amount.some(x=>x.unit===asset)));
  provider.submitTx=async cbor=>{
    const tx=core.Transaction.fromCbor(cbor as never);
    const hash=tx.getId();
    expect(cbor.length/2).toBeLessThanOrEqual(protocol.maxTxSize);
    const redeemers=tx.witnessSet().redeemers()?.values()??[];
    const memory=redeemers.reduce((sum,r)=>sum+r.exUnits().mem(),0n);
    const steps=redeemers.reduce((sum,r)=>sum+r.exUnits().steps(),0n);
    expect(memory).toBeLessThanOrEqual(BigInt(protocol.maxTxExMem));
    expect(steps).toBeLessThanOrEqual(BigInt(protocol.maxTxExSteps));
    for(const i of tx.body().inputs().values()){
      const found=rows.findIndex(row=>ref(row.input)===i.transactionId()+"#"+i.index());
      if(found>=0)rows.splice(found,1);
    }
    tx.body().outputs().forEach((out,i)=>rows.push(core.fromTxUnspentOutput(
      new core.TransactionUnspentOutput(new core.TransactionInput(hash,BigInt(i)),out))));
    return hash;
  };
  const app=new Pilot(provider,dir);
  const reserveDrafts=new Map<string,Awaited<ReturnType<Pilot["prepare"]>>>();
  async function payer(i:number, tokens:Record<string,string>={}){
    const wallet=new MeshWallet({networkId:0,key:{type:"mnemonic",words:MeshWallet.brew() as string[]}});
    await wallet.init();
    const address=await wallet.getChangeAddress();
    for(const [outputIndex,quantity] of ["100000000","10000000","10000000"].entries())
      rows.push({input:{txHash:String(i).padStart(64,"0"),outputIndex},output:{address,amount:[{unit:"lovelace",quantity}]}});
    if(Object.keys(tokens).length)rows.push({input:{txHash:String(i).padStart(64,"0"),outputIndex:3},
      output:{address,amount:[{unit:"lovelace",quantity:"5000000"},...Object.entries(tokens).map(([unit,quantity])=>({unit,quantity}))]}});
    return async(action:string,data:object={})=>{
      const utxos=rows.filter(u=>u.output.address===address).map(u=>core.toTxUnspentOutput(u).toCbor());
      const review=await app.prepare({action,address:core.Address.fromBech32(address).toBytes(),utxos,...data} as never);
      if(action==="create") reserveDrafts.set(review.hash,review);
      const witnesses=await wallet.signTxWitnesses(review.tx);
      const result=await app.submit({ticket:review.ticket,witnesses} as never);
      expect(result.hash).toBe(review.hash);
      expect((await app.status()).receipts.find(r=>r.hash===review.hash)?.observed).toBeTruthy();
      return review.hash;
    };
  }
  return {app,rows,ref,payer,provider,reserveDrafts};
}
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers()});
describe("Preprod interface",()=>{
  it.runIf(hasBundledBlueprint()).each(["tADA","Demo tUSDM"] as const)("settles the first sponsored date once, preserves the second, and refunds unused support in %s",async currency=>{
    const dir=mkdtempSync(join(tmpdir(),"pledge-flexible-"));
    try{
      const {app,payer,rows}=testLedger(dir);
      const units=currency==="tADA"?{} as Record<string,string>:{[tokenUnits[currency]]:"900000000"};
      const setup=await payer(1),host=await payer(2),guest=await payer(3,units),sponsor=await payer(4,units);
      await setup("setup");
      if(currency==="tADA"){
        await sponsor("fundFees",{feeContract:"flexible"});
        await expect(sponsor("fundFees",{feeContract:"flexible"})).rejects.toThrow(/already exists/);
      }
      const closes=Date.now()+600000, terms={title:"Two-date Meetup",category:"Networking",place:"San Diego",price:10,currency,capacity:2,early:closes+600000,late:closes+1200000,closes};
      const parent=await host("flexCreate",{terms});
      await sponsor("flexSponsor",{parent,support:7});
      await guest("flexJoin",{parent,quantity:2,together:true,choices:["early","late"]});
      await guest("flexJoin",{parent,quantity:2,together:false,choices:["late"]});
      const status=async(hash:string)=>(await app.status()).plans.find(p=>p.hash===hash)!;
      const early=await host("flexSettle",{parent,slot:"early"});
      const amount=(hash:string,unit:string)=>rows.find(r=>r.input.txHash===hash && r.input.outputIndex===0)!.output.amount.find(a=>a.unit===unit)?.quantity;
      expect(amount(early,currency==="tADA"?"lovelace":tokenUnits[currency])).toBe(currency==="tADA"?"29730000":"26730000");
      expect((await status(parent)).slots.map(s=>s.open)).toEqual([false,true]);
      await expect(sponsor("flexSponsor",{parent,support:5})).rejects.toThrow(/before the first payout/);
      const late=await host("flexSettle",{parent,slot:"late"});
      expect(amount(late,currency==="tADA"?"lovelace":tokenUnits[currency])).toBe(currency==="tADA"?"22800000":"19800000");
      expect((await status(parent)).slots.every(s=>!s.open)).toBe(true);
      if(currency==="tADA"){
        await expect(sponsor("collectFees",{feeContract:"flexible"})).rejects.toThrow(/Settings/);
        await setup("collectFees",{feeContract:"flexible"});
        expect((await app.status()).feeAccounts.flexible).toBe("0");
      }
      const unused=await host("flexCreate",{terms});
      await sponsor("flexSponsor",{parent:unused,support:9});
      await guest("flexJoin",{parent:unused,quantity:1,choices:["early"]});
      const [seat]=(await status(unused)).seats;
      await expect(host("flexClose",{parent:unused})).rejects.toThrow(/close/);
      vi.setSystemTime(closes+9000);
      const close=await guest("flexClose",{parent:unused});
      expect(amount(close,"lovelace")).toBe("6000000");
      await expect(host("flexRefund",{parent:unused,targets:[seat.ref]})).rejects.toThrow(/original wallet/);
      const back=await guest("flexRefund",{parent:unused,targets:[seat.ref]});
      expect(amount(back,currency==="tADA"?"lovelace":tokenUnits[currency])).toBe("10000000");
    }finally{rmSync(dir,{recursive:true,force:true});}
  },180000);
  it.runIf(hasBundledBlueprint())("pays twelve separate token seats and ten sponsors within ledger limits",async()=>{
    const dir=mkdtempSync(join(tmpdir(),"pledge-flex-budget-"));
    try{
      const {app,payer}=testLedger(dir);
      const currency="Demo tiUSD",unit=tokenUnits[currency];
      const settings=await payer(1),host=await payer(2),guest=await payer(3,{[unit]:"900000000"}),supporter=await payer(4,{[unit]:"900000000"});
      await settings("setup");
      const closes=Date.now()+900000;
      const parent=await host("flexCreate",{terms:{title:"Group session",place:"Park",category:"Sports",price:5,currency,capacity:12,early:closes+600000,late:closes+900000,closes}});
      for(let i=0;i<10;i++)await supporter("flexSponsor",{parent,support:5});
      await guest("flexJoin",{parent,quantity:12,together:false,choices:["early","late"]});
      await host("flexSettle",{parent,slot:"early"});
      expect((await app.status()).plans.find(p=>p.hash===parent)?.slots[0].open).toBe(false);
      const unused=await host("flexCreate",{terms:{title:"Party recovery",place:"Park",category:"Sports",price:5,currency,capacity:12,early:closes+600000,late:closes+900000,closes}});
      for(const slot of ["early","late"])await guest("flexJoin",{parent:unused,quantity:12,together:false,choices:[slot]});
      vi.setSystemTime(closes+9000);
      const targets=(await app.status()).plans.find(p=>p.hash===unused)!.seats.map(s=>s.ref);
      expect(targets).toHaveLength(24);
      await guest("flexRefund",{parent:unused,targets});
    }finally{rmSync(dir,{recursive:true,force:true});}
  },180000);
  it("only sends the key as a Demeter header and scopes the lookup", async()=>{
    const http=vi.fn(async()=>Response.json({id:1,result:[{transaction:{id:"aa"},index:1,
      address:"a",value:{ada:{lovelace:123},abc:{"":1}},datum:"d87980"}]}));
    vi.stubGlobal("fetch",http);
    const d=new Demeter("preprod","private-example");
    const outputs=await d.fetchAddressUTxOs("a","abc");
    expect(outputs[0].output.plutusData).toBe("d87980");
    expect(http).toHaveBeenCalledWith("https://cardano-preprod-v6.ogmios-m1.dmtr.host",
      expect.objectContaining({headers:expect.objectContaining({"dmtr-api-key":"private-example"}),
      body:expect.stringContaining('"addresses":["a"]')}));
    expect(JSON.stringify(d)).not.toContain("private-example");
  });
  it("uses Ogmios submission and never retries an ambiguous result", async()=>{
    const http=vi.fn().mockResolvedValueOnce(Response.json({id:1,result:{transaction:{id:"abc"}}}))
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(Response.json({id:1,error:{code:3122}},{status:400}));
    vi.stubGlobal("fetch",http);
    const d=new Demeter("preprod","private-example");
    expect(await d.submitTx("1234")).toBe("abc");
    expect(JSON.parse(http.mock.calls[0][1].body)).toEqual({
      jsonrpc:"2.0",method:"submitTransaction",id:1,params:{transaction:{cbor:"1234"}}
    });
    await expect(d.submitTx("5678")).rejects.toThrow("timeout");
    await expect(d.submitTx("9abc")).rejects.toMatchObject({code:3122});
    expect(http).toHaveBeenCalledTimes(3);
  });
  it("rejects mainnet change addresses and missing configuration",()=>{
    expect(()=>walletAddress("61"+"ab".repeat(28))).toThrow();
    expect(()=>new Demeter("preprod","")).toThrow();
  });
  it("pins the published demo units to the public Preprod dispenser",()=>{
    const source="addr_test1qpvhlhdcfe4dpvygz5ewxl6h7a5gz5rplku57m7q47nkh9478vvu4c5ak2w2wv4hs832afq7y9lhm9du34q4rzxcymuslukqu0";
    expect(resolveNativeScriptHash({type:"sig",keyHash:deserializeAddress(source).pubKeyHash})).toBe(demoPolicyId);
  });
  it("funds a Meetup seat plus hosting and joining Pottery from one starter pack",async()=>{
    const dir=mkdtempSync(join(tmpdir(),"pledge-faucet-"));
    try{
      const {provider,rows,app,payer}=testLedger(dir);
      const defaultFaucet=new Faucet(provider,dir);
      const source=await defaultFaucet.address();
      const policy=resolveNativeScriptHash({type:"sig",keyHash:deserializeAddress(source).pubKeyHash});
      const faucet=new Faucet(provider,dir,policy);
      const wallet=new MeshWallet({networkId:0,key:{type:"mnemonic",words:MeshWallet.brew() as string[]}});
      await wallet.init();
      const address=await wallet.getChangeAddress(), hex=core.Address.fromBech32(address).toBytes();
      rows.push({input:{txHash:"b1".repeat(32),outputIndex:0},output:{address:source,amount:[
        {unit:"lovelace",quantity:"41999999"}]}});
      expect((await faucet.status()).available.pack).toBe(false);
      rows[0].output.amount[0].quantity="42000000";
      vi.setSystemTime(Date.now()+16000);
      expect((await faucet.status()).available.pack).toBe(true);
      await expect(faucet.claim("61"+"ab".repeat(28))).rejects.toThrow(/Preprod wallet/);
      expect((await defaultFaucet.status()).available.pack).toBe(false);
      const submit=vi.spyOn(provider,"submitTx");
      submit.mockRejectedValueOnce(new LedgerRejection(3122));
      await expect(faucet.claim(hex)).rejects.toThrow(/claim is still available/);
      expect(await faucet.receipt(hex)).toBeNull();
      submit.mockRejectedValueOnce(new Error("network timeout"));
      const pending=await faucet.claim(hex);
      expect(await faucet.claim(hex)).toMatchObject({hash:pending.hash,repeat:true,accepted:false});
      vi.setSystemTime(Date.now()+310000);
      expect(await faucet.receipt(hex)).toBeNull();
      submit.mockClear();
      const result=await faucet.claim(hex);
      const minted=core.Transaction.fromCbor(submit.mock.calls[0][0] as never).body().mint()!;
      expect([...minted.keys()].map(String).sort()).toEqual(Object.values(demoAssetNames).map(name=>policy+name).sort());
      expect([...minted.values()]).toEqual([50000000n,50000000n,50000000n]);

      const returns=rows.filter(r=>r.input.txHash===result.hash && r.output.address===address);
      expect(returns).toHaveLength(3);
      expect(returns.map(r=>r.output.amount.find(a=>a.unit==="lovelace")?.quantity)).toEqual(["2000000","5000000","33000000"]);
      expect(returns[0].output.amount.filter(a=>a.unit!=="lovelace").map(a=>a.unit).sort()).toEqual(Object.values(demoAssetNames).map(name=>policy+name).sort());
      expect(returns[0].output.amount.filter(a=>a.unit!=="lovelace").every(a=>a.quantity==="50000000")).toBe(true);
      const restarted=new Faucet(provider,dir);
      expect(await restarted.address()).toBe(source);
      expect(await restarted.claim(hex)).toMatchObject({hash:result.hash,repeat:true,confirmed:true});
      expect(await restarted.receipt(hex)).toMatchObject({hash:result.hash,confirmed:true});

      const host=await payer(590);
      await host("setup");
      const closes=Date.now()+900000;
      const parent=await host("meetupCreate",{meetupTerms:{kind:"meetup",title:"10 tADA Meetup",place:"San Diego",category:"Learning",
        capacity:30,price:10,threshold:"attendance",target:20,closes,confirmBy:closes+900000,early:closes+3600000}});
      const utxos=returns.map(row=>core.toTxUnspentOutput(row).toCbor());
      const request={action:"meetupJoin",parent,quantity:1,address:hex,utxos};
      await app.prepare(request as never);
      const reserved={...request,collateralUtxos:[utxos[1]]};
      const firstReview=await app.prepare(reserved as never);
      const firstSignature=await wallet.signTxWitnesses(firstReview.tx);
      // A second guest signs against the same event before the first guest submits.
      const otherGuest=await payer(591);
      await otherGuest("meetupJoin",{parent,quantity:1});
      const submissions=submit.mock.calls.length;
      await expect(app.submit({ticket:firstReview.ticket,witnesses:firstSignature} as never)).rejects.toBeInstanceOf(StaleMeetupReview);
      expect(submit.mock.calls.length).toBe(submissions);
      const draft=await app.prepare(reserved as never);
      await app.submit({ticket:draft.ticket,witnesses:await wallet.signTxWitnesses(draft.tx)} as never);
      const meetup=(await app.status()).meetups.find(m=>m.hash===parent);
      expect(meetup).toMatchObject({seats:2,gross:20000000});
      expect(rows).toContainEqual(returns[1]);

      await host("fundFees",{feeContract:"party"});
      const terms={title:"Pottery Workshop",place:"North Park",category:"Art",price:12,capacity:4,
        closes,early:closes+3600000,late:closes+7200000};
      // Some mobile wallets omit their reserved collateral from regular spending inputs.
      const spendable=()=>rows.filter(r=>r.output.address===address && r!==returns[1]).map(r=>core.toTxUnspentOutput(r).toCbor());
      const launch=await app.prepare({action:"create",address:hex,utxos:spendable(),terms} as never);
      await app.submit({ticket:launch.ticket,witnesses:await wallet.signTxWitnesses(launch.tx)} as never);
      const either={action:"join",parent:launch.hash,address:hex,choices:["early","late"],quantity:1,together:true};
      const pledge=await app.prepare({...either,utxos:spendable()} as never);
      expect(pledge.outputs.find(o=>o.label==="deposit0")?.lovelace).toBe("12000000");
      await app.submit({ticket:pledge.ticket,witnesses:await wallet.signTxWitnesses(pledge.tx)} as never);
      expect((await app.status()).plans.find(p=>p.hash===launch.hash)?.seats[0]).toMatchObject({choices:["early","late"],quantity:1});
      expect(rows).toContainEqual(returns[1]);

      // A second guest holds their spending ADA alongside native tokens.
      await payer(592);
      const guestRows=rows.filter(r=>r.input.txHash===String(592).padStart(64,"0"));
      const mixed=guestRows[0], plain=guestRows[1];
      mixed.output.amount=[{unit:"lovelace",quantity:"7398529"},{unit:policy+demoAssetNames["Demo tUSDM"],quantity:"10000000"}];
      plain.output.amount[0].quantity="5000000";
      const mixedRequest=()=>({...either,address:core.Address.fromBech32(mixed.output.address).toBytes(),
        utxos:[plain,mixed].map(r=>core.toTxUnspentOutput(r).toCbor())});
      await expect(app.prepare(mixedRequest() as never)).rejects.toMatchObject({code:"INSUFFICIENT_FUNDS"});
      mixed.output.amount[0].quantity="20000000";
      const mixedDraft=await app.prepare(mixedRequest() as never);
      expect(mixedDraft.outputs.find(o=>o.change)?.assets).toContainEqual({unit:policy+demoAssetNames["Demo tUSDM"],quantity:"10000000"});
      expect(mixedDraft.outputs.find(o=>o.label==="deposit0")?.assets).toEqual([]);

    }finally{rmSync(dir,{recursive:true,force:true})}
  },30000);
  it("funds an ADA Meetup from token change and lets the same guest add affordable stablecoin seats",async()=>{
    const dir=mkdtempSync(join(tmpdir(),"pledge-meetup-funds-"));
    try{
      const {payer,rows,app}=testLedger(dir),host=await payer(620);
      await host("setup");
      const now=Date.now(),unit=tokenUnits["Demo tUSDM"];
      const terms={kind:"meetup",category:"Learning",title:"DRMZ Meetup",place:"Hopnonymous",capacity:30,price:10,
        threshold:"attendance",target:4,closes:now+900000,confirmBy:now+1800000,early:now+3600000};
      const ada=await host("meetupCreate",{meetupTerms:terms});
      const stable=await host("meetupCreate",{meetupTerms:{...terms,currency:"Demo tUSDM"}});
      const guest=await payer(621,{[unit]:"50000000"});
      const guestInputs=rows.filter(u=>u.input.txHash===String(621).padStart(64,"0"));
      const [collateralInput,,,mixed]=guestInputs;
      collateralInput.output.amount[0].quantity="5000000";
      mixed.output.amount[0].quantity="30000000";
      const cbor=(u:UTxO)=>core.toTxUnspentOutput(u).toCbor();
      const paid=await guest("meetupJoin",{parent:ada,quantity:1,utxos:[cbor(mixed)],collateralUtxos:[cbor(collateralInput)]});
      expect(rows).toContain(collateralInput);
      expect(rows.find(u=>u.input.txHash===paid && u.output.address===mixed.output.address)?.output.amount)
        .toContainEqual({unit,quantity:"50000000"});
      // The phone wallet can cover the evaluated fee, even though Mesh's first estimate is too high.
      const phone=await payer(622,Object.fromEntries(Object.values(demoAssetNames).map(name=>[demoPolicyId+name,"10000000"])));
      const [pure,,,tokenChange]=rows.filter(u=>u.input.txHash===String(622).padStart(64,"0"));
      pure.output.amount[0].quantity="5000000";
      tokenChange.output.amount[0].quantity="7398529";
      const phoneRequest={parent:ada,quantity:1,utxos:[cbor(pure),cbor(tokenChange)]};
      await expect(phone("meetupJoin",{...phoneRequest,collateralUtxos:[cbor(pure)]})).rejects.toThrow("Your pledge needs 10 tADA");
      const booked=await phone("meetupJoin",phoneRequest);
      const phoneChange=rows.find(u=>u.input.txHash===booked && u.output.address===tokenChange.output.address);
      expect(phoneChange?.output.amount.filter(a=>a.unit!=="lovelace")).toHaveLength(3);
      await guest("meetupJoin",{parent:stable,quantity:4});
      await expect(guest("meetupJoin",{parent:stable,quantity:2})).rejects.toThrow("Your wallet has 10. You need 10 more Demo tUSDM.");
      await guest("meetupJoin",{parent:stable,quantity:1});
      const event=(await app.status()).meetups.find(m=>m.hash===stable)!;
      expect(event).toMatchObject({seats:5,gross:50000000});
      expect(event.entries).toHaveLength(2);
      expect(event.entries[0].address).toBe(event.entries[1].address);
      const cancelled=await host("meetupCancel",{parent:stable});
      const returned=rows.filter(u=>u.input.txHash===cancelled && u.output.address===mixed.output.address);
      expect(returned).toHaveLength(2);
      expect(returned.map(u=>u.output.amount.find(a=>a.unit===unit)?.quantity).sort()).toEqual(["10000000","40000000"]);
    }finally{rmSync(dir,{recursive:true,force:true})}
  },30000);
  it.each(["tUSDCx","Demo tUSDCx","Demo tUSDM","Demo tiUSD"] as const)("settles and refunds a Meetup in %s",async(currency)=>{
    const dir=mkdtempSync(join(tmpdir(),"pledge-extra-asset-"));
    try{
      const {payer,rows}=testLedger(dir), treasury=await payer(101),host=await payer(102);
      await treasury("setup");
      const now=Date.now(),closes=now+900000;
      const terms={kind:"meetup",currency,category:"Learning",title:"DRMZ Meetup",place:"San Diego",capacity:5,price:15,
        threshold:"attendance",target:2,closes,confirmBy:closes+900000,early:closes+3600000};
      const unit=tokenUnits[currency],guest=await payer(103,{[unit]:"100000000"});
      const other=await payer(104,{[currency==="tUSDCx"?tokenUnits["Demo tUSDCx"]:currency==="Demo tUSDCx"?tokenUnits.tUSDCx:tUsdmUnit]:"100000000"});
      const create=()=>host("meetupCreate",{meetupTerms:terms});
      const cancel=await create(),confirm=await create();
      await expect(other("meetupJoin",{parent:cancel,quantity:2})).rejects.toThrow(`Your wallet has 0. You need 30 more ${currency}.`);
      for(const parent of [cancel,confirm])await guest("meetupJoin",{parent,quantity:2});
      const refund=await host("meetupCancel",{parent:cancel});
      const amounts=(hash:string)=>rows.filter(r=>r.input.txHash===hash).map(r=>r.output.amount);
      expect(amounts(refund)).toContainEqual(expect.arrayContaining([{unit,quantity:"30000000"},{unit:"lovelace",quantity:"2000000"}]));
      vi.setSystemTime(closes+10000);
      const paid=amounts(await host("meetupConfirm",{parent:confirm}));
      expect(paid[0]).toContainEqual({unit,quantity:"29700000"});
      expect(paid[1]).toContainEqual({unit,quantity:"300000"});
      expect(paid[2]).toEqual([{unit:"lovelace",quantity:"2000000"}]);
    } finally{rmSync(dir,{recursive:true,force:true})}
  },60000);
  it.runIf(hasBundledBlueprint())("settles and returns pinned tUSDM and each guest’s ADA, including a full roster",async()=>{
    const dir=mkdtempSync(join(tmpdir(),"pledge-usdm-"));
    try {
      const {app,rows,payer}=testLedger(dir);
      const treasury=await payer(700), host=await payer(701);
      await treasury("setup");
      const now=Date.now(),closes=now+900000,confirmBy=closes+1200000;
      const terms={kind:"meetup",currency:"tUSDM",title:"Stablecoin Meetup",place:"San Diego",category:"Learning",
        price:15,capacity:30,threshold:"attendance",target:20,closes,confirmBy,early:confirmBy+3600000};
      const create=(actor=host)=>actor("meetupCreate",{meetupTerms:terms});
      const cancel=await create(),pay=await create(),missed=await create(),combined=await create(treasury);
      const wrong=await payer(702,{["aa".repeat(28)+tUsdmUnit.slice(56)]:"300000000"});
      await expect(wrong("meetupJoin",{parent:cancel,quantity:1})).rejects.toThrow(/Your wallet has 0. You need 15 more tUSDM/);
      const guest=await payer(703,{[tUsdmUnit]:"900000000"});
      for(const parent of [cancel,pay]) await guest("meetupJoin",{parent,quantity:1});
      await guest("meetupJoin",{parent:missed,quantity:2});
      await guest("meetupJoin",{parent:combined,quantity:20});
      await expect(guest("meetupCancel",{parent:cancel})).rejects.toThrow(/Only the host/);
      // Maximum distinct refund outputs: 30 attendees and 10 sponsors.
      for(let i=0;i<39;i++){
        const contributor=await payer(710+i,{[tUsdmUnit]:"100000000"});
        const contribution=i<29?{quantity:1}:{quantity:0,support:5};
        for(const parent of [cancel,pay])await contributor("meetupJoin",{parent,...contribution});
      }
      const amount=(u:UTxO,unit:string)=>Number(u.output.amount.find(a=>a.unit===unit)?.quantity??0);
      const state=(await app.status()).meetups.find(m=>m.hash===cancel)!;
      expect(state).toMatchObject({seats:30,sponsors:10,gross:500_000_000,qualifies:true});
      const refund=await host("meetupCancel",{parent:cancel});
      const paidEntries=new Set<number>();
      const refunds=rows.filter(u=>u.input.txHash===refund);
      for(const e of state.entries) {
        const index=refunds.findIndex((u,i)=>!paidEntries.has(i) && u.output.address===e.address &&
          amount(u,tUsdmUnit)===e.amount && amount(u,"lovelace")===2000000);
        expect(index).toBeGreaterThanOrEqual(0);
        paidEntries.add(index);
      }
      vi.setSystemTime(closes+10000);
      const closed=await host("meetupConfirm",{parent:pay});
      const payout=rows.filter(u=>u.input.txHash===closed);
      expect(amount(payout[0],tUsdmUnit)).toBe(495000000);
      expect(amount(payout[1],tUsdmUnit)).toBe(5000000);
      expect(payout.slice(2,2+state.entries.length).map(u=>[u.output.address,amount(u,"lovelace")]))
        .toEqual(state.entries.map(e=>[e.address,2000000]));
      const together=await treasury("meetupConfirm",{parent:combined});
      expect(amount(rows.find(u=>u.input.txHash===together)!,tUsdmUnit)).toBe(300000000);
      await guest("meetupReturn",{parent:missed});
      expect((await app.status()).feeAccounts.meetup).toBeNull();
    }finally{rmSync(dir,{recursive:true,force:true})}
  },300000);
  it.runIf(hasBundledBlueprint())("confirms or atomically refunds a full single-date Meetup with sponsors",async()=>{
    const dir=mkdtempSync(join(tmpdir(),"pledge-meetup-"));
    try {
      const {app,rows,payer}=testLedger(dir);
      const treasury=await payer(200),host=await payer(201);
      await treasury("setup");
      const now=Date.now(),closes=now+900000,confirmBy=closes+1200000;
      const meetupTerms={kind:"meetup",title:"San Diego Meetup",place:"Balboa Park",category:"Learning",
        price:10,capacity:30,threshold:"attendance",target:20,closes,confirmBy,early:confirmBy+3600000};
      const create=(changes={})=>host("meetupCreate",{meetupTerms:{...meetupTerms,...changes}});
      const sample=await create();
      const state=async(parent:string)=>(await app.status()).meetups.find(p=>p.hash===parent)!;
      expect(app.inviteTerms(sample)?.terms.title).toBe("San Diego Meetup");
      await treasury("fundFees",{feeContract:"meetup"});
      const small=await create({threshold:"funding",target:5});
      const guests=await Promise.all(Array.from({length:40},(_,i)=>payer(210+i)));
      const join=(i:number,parent:string,quantity=1,support?:number)=>guests[i]("meetupJoin",{parent,quantity,support});
      await expect(guests[0]("meetupCancel",{parent:sample})).rejects.toThrow(/Only the host/);
      await expect(guests[0]("meetupReturn",{parent:sample})).rejects.toThrow(/Returns open/);
      for(let i=0;i<30;i++)await join(i,sample);
      await expect(join(30,sample)).rejects.toThrow(/too few seats/);
      for(let i=30;i<40;i++)await join(i,sample,0,5);
      await expect(join(0,sample,0,5)).rejects.toThrow(/sponsor/);
      await join(0,small,0,5);
      const full=await state(sample);
      expect(new Set(full.entries.map(e=>e.address)).size).toBe(40);
      expect(full).toMatchObject({seats:30,gross:350000000,sponsors:10,phase:"open",qualifies:true});
      await expect(host("meetupConfirm",{parent:sample})).rejects.toThrow(/Confirmation requires/);
      const cancel=await host("meetupCancel",{parent:sample});
      expect((await state(sample)).phase).toBe("cancelled");
      const paid=rows.filter(u=>u.input.txHash===cancel);
      for(const e of full.entries)expect(paid.some(u=>u.output.address===e.address && Number(u.output.amount[0].quantity)===e.amount)).toBe(true);
      await expect(join(0,sample)).rejects.toThrow(/closed/);
      const filled=await create(),missed=await create(),funded=await create({threshold:"funding",target:150}),timeout=await create();
      for(let i=0;i<30;i++)await join(i,filled);
      await join(0,missed,2);
      await join(1,funded,2);await join(2,funded,0,65);await join(3,funded,0,65);
      await join(4,timeout,5);await join(5,timeout,5);await join(6,timeout,5);await join(7,timeout,5);
      vi.setSystemTime(closes+10000);
      expect(await state(filled)).toMatchObject({phase:"confirmable",seats:30});
      await expect(guests[0]("meetupConfirm",{parent:filled})).rejects.toThrow(/Only the host/);
      await expect(guests[0]("meetupReturn",{parent:filled})).rejects.toThrow(/Returns open/);
      await expect(host("meetupConfirm",{parent:missed})).rejects.toThrow(/Confirmation requires/);
      await host("meetupConfirm",{parent:small});
      expect((await app.status()).feeAccounts.meetup).toBe("50000");
      await treasury("collectFees",{feeContract:"meetup"});
      expect((await app.status()).feeAccounts.meetup).toBe("0");
      const payout=await host("meetupConfirm",{parent:filled});
      expect(rows.filter(r=>r.input.txHash===payout).map(r=>r.output.amount[0].quantity)).toEqual(expect.arrayContaining(["300000000","3000000"]));
      await host("meetupConfirm",{parent:funded});
      expect((await state(funded)).phase).toBe("confirmed");
      await guests[1]("meetupReturn",{parent:missed});
      vi.setSystemTime(confirmBy+10000);
      await expect(host("meetupConfirm",{parent:timeout})).rejects.toThrow(/Confirmation requires/);
      await guests[1]("meetupReturn",{parent:timeout});
      expect((await state(timeout)).phase).toBe("returned");
    }finally{rmSync(dir,{recursive:true,force:true});}
  },180000);
  it.runIf(hasBundledBlueprint())("builds and witnesses Settings, sessions, deposits, settlement and recovery offline",async()=>{
    // Real Mesh serialization, local evaluation and disposable signatures. This stub
    // only models spent/unspent outputs, not consensus or public network acceptance.
    const dir=mkdtempSync(join(tmpdir(),"pledge-test-"));
    try{
      const {app,rows,ref,payer,provider,reserveDrafts}=testLedger(dir);
      const treasury=await payer(1);
      expect(app.verification()).toBeNull();
      const settingsHash=await treasury("setup");
      const verified=app.verification()!;
      expect(verified.launch).toBe(settingsHash);
      expect(verified.contract).toBe((await app.status()).flexEscrow);
      expect(verified.policy).toBe((await app.status()).policy);
      expect(verified.settings).toMatch(/^addr_test1/);
      const host=await payer(9);
      const closes=Date.now()+900000;
      const terms={title:"Pickleball",place:"Park",category:"Sports",price:20,closes,early:closes+600000,late:closes+1200000};
      const treasuryAddress=(await app.status()).treasury;
      const directPlan=await host("create",{terms:{...terms,price:50}});
      const buyers=await Promise.all([20,21,22,23].map(payer));
      for(const join of buyers) await join("join",{parent:directPlan,choices:["early"]});
      const hostAddress=(await app.status()).plans.find(p=>p.hash===directPlan)!.venue;
      const hostInputs=rows.filter(u=>u.output.address===hostAddress);
      const designated=hostInputs.find(u=>u.output.amount[0].quantity==="10000000")!;
      const hostCollateral=[core.toTxUnspentOutput(designated).toCbor()];
      const payoutReview=await app.prepare({action:"settle",parent:directPlan,slot:"early",
        address:core.Address.fromBech32(hostAddress).toBytes(),
        utxos:hostInputs.map(u=>core.toTxUnspentOutput(u).toCbor()),collateralUtxos:hostCollateral} as never);
      const payoutBody=core.Transaction.fromCbor(payoutReview.tx as never).body();
      const usesReserved=(i:{transactionId():string;index():bigint})=>
        i.transactionId()===designated.input.txHash && Number(i.index())===designated.input.outputIndex;
      expect(payoutBody.collateral()?.values().some(usesReserved)).toBe(true);
      expect(payoutBody.inputs().values().some(usesReserved)).toBe(false);
      const directPayout=await host("settle",{parent:directPlan,slot:"early",collateralUtxos:hostCollateral});
      expect(rows.some(r=>r.input.txHash===directPayout && r.output.address===treasuryAddress && r.output.amount[0].quantity==="2000000")).toBe(true);
      expect((await app.status()).feeAccounts.party).toBeNull();

      const settingsHosted=await treasury("create",{terms:{...terms,title:"Pickleball Doubles",price:5}});
      const firstReview=reserveDrafts.get(settingsHosted)!;
      expect(firstReview.summary).toContain("two 3 tADA reserves for Pickleball Doubles");
      expect(firstReview.outputs.filter(o=>!o.change).map(o=>o.lovelace).sort()).toEqual(["2000000","3000000","3000000"]);
      expect((await app.status()).feeAccounts.party).toBe("0");
      await expect(treasury("fundFees",{feeContract:"party"})).rejects.toThrow(/already exists/);
      for(const join of buyers) await join("join",{parent:settingsHosted,choices:["early"]});
      const combined=await treasury("settle",{parent:settingsHosted,slot:"early"});
      expect(rows.some(r=>r.input.txHash===combined && r.output.address===treasuryAddress && r.output.amount[0].quantity==="23000000")).toBe(true);
      const parent=await host("create",{terms});
      for(let i=2;i<6;i++)await (await payer(i))("join",{parent,choices:["early","late"]});
      const last=await payer(6);
      await last("join",{parent,choices:["late"]});
      const plan=(await app.status()).plans.find(p=>p.hash===parent)!;
      expect(plan.slots[0].roster).toHaveLength(4);
      const payout=await host("settle",{parent,slot:"early"});
      expect(plan.feeBps).toBe(100);
      expect(rows.some(row=>row.input.txHash===payout && row.output.address===plan.venue &&
        row.output.amount[0].quantity==="82200000")).toBe(true);
      expect((await app.status()).feeAccounts.party).toBe("800000");
      await expect(host("collectFees")).rejects.toThrow(/Settings/);
      await treasury("collectFees",{feeContract:"party"});
      expect((await app.status()).feeAccounts.party).toBe("0");
      const after=(await app.status()).plans.find(p=>p.hash===parent)!;
      expect(after.slots[0].joinable).toBe(false);
      expect(after.seats).toHaveLength(1);
      expect(after.pastSeats).toHaveLength(4);
      expect(after.pastSeats.every(s=>s.outcome==="settle" && s.session==="early")).toBe(true);
      // Exercise the most expensive supported size with two choices per deposit
      // and a rolling balance. Fixed pledges keep their original fee account.
      await expect(treasury("fundFees",{feeContract:"sized"})).rejects.toThrow(/archived/);
      const large=await host("create",{terms:{...terms,price:5,capacity:maxCapacity}});
      for(let i=0;i<maxCapacity-1;i++) await (await payer(40+i))("join",{parent:large,choices:["early","late"]});
      await expect(host("settle",{parent:large,slot:"late"})).rejects.toThrow(/no longer complete/);
      const finalPlayer=await payer(70);
      await finalPlayer("join",{parent:large,choices:["late"]});
      const capped=(await app.status()).plans.find(p=>p.hash===large)!;
      expect(capped.terms?.capacity).toBe(maxCapacity);
      expect(capped.slots[1].roster).toHaveLength(maxCapacity);
      const largePayout=await host("settle",{parent:large,slot:"late"});
      expect(rows.some(u=>u.input.txHash===largePayout && u.output.address===capped.venue &&
        u.output.amount[0].quantity===String(3000000+maxCapacity*4950000))).toBe(true);
      expect((await app.status()).feeAccounts).toEqual({flexible:null,meetup:null,party:String(maxCapacity*50000),bundled:null,sized:null,fixed:null});
      await treasury("collectFees",{feeContract:"party"});
      const small=await treasury("create",{terms:{...terms,capacity:minCapacity}});
      for(const join of buyers.slice(0,minCapacity)) await join("join",{parent:small,choices:["early"]});
      await expect(last("join",{parent:small,choices:["early"]})).rejects.toThrow(/filled/);
      await treasury("settle",{parent:small,slot:"early"});
      await last("join",{parent:small,choices:["late"]});
      // One signature funds two seats as a single indivisible input.
      const duo=await host("create",{terms});
      const couple=await payer(74);
      const partyHash=await couple("join",{parent:duo,choices:["early","late"],quantity:2});
      const duoPlan=(await app.status()).plans.find(p=>p.hash===duo)!;
      expect(duoPlan.partySeats).toBe(true);
      expect(duoPlan.seats).toHaveLength(1);
      expect(duoPlan.seats[0].quantity).toBe(2);
      expect(rows.some(r=>r.input.txHash===partyHash && r.output.amount[0].quantity==="40000000")).toBe(true);
      await expect(couple("join",{parent:duo,choices:["early"]})).rejects.toThrow(/already joined/);
      await expect(host("settle",{parent:duo,slot:"early"})).rejects.toThrow(/complete/);
      for (const buyer of buyers.slice(0,2)) await buyer("join",{parent:duo,choices:["late"]});
      await host("settle",{parent:duo,slot:"late"});
      const paidParty=(await app.status()).plans.find(p=>p.hash===duo)!;
      expect(paidParty.pastSeats.find(s=>s.quantity===2)?.session).toBe("late");
      expect(paidParty.seats).toHaveLength(0);

      // With one opening on each boat, two independently funded seats may join.
      const split=await host("create",{terms:{...terms,capacity:2,price:5}});
      await buyers[0]("join",{parent:split,choices:["early"]});
      await buyers[1]("join",{parent:split,choices:["late"]});
      await expect(couple("join",{parent:split,choices:["early","late"],quantity:2})).rejects.toThrow(/too few/);
      await expect(couple("join",{parent:split,choices:["early"],quantity:1.5})).rejects.toThrow(/whole seat/);
      await couple("join",{parent:split,choices:["early","late"],quantity:2,together:false});
      await host("settle",{parent:split,slot:"early"});
      const splitPlan=(await app.status()).plans.find(p=>p.hash===split)!;
      expect(splitPlan.seats).toHaveLength(2);
      expect(splitPlan.pastSeats.filter(s=>s.session==="early")).toHaveLength(2);
      const sailing=await host("create",{terms});
      await host("join",{parent:sailing,choices:["early","late"],quantity:2});
      await last("join",{parent:sailing,choices:["late"]});
      const family=await payer(90);
      const familyPlan=await family("create",{terms:{...terms,price:5,capacity:maxCapacity}});
      await family("join",{parent:familyPlan,quantity:maxCapacity,together:false,choices:["early","late"]});
      const familyStatus=(await app.status()).plans.find(p=>p.hash===familyPlan)!;
      const familyTargets=[...familyStatus.seats,...familyStatus.slots].map(s=>s.ref);
      expect(familyTargets).toHaveLength(maxCapacity+2);
      const emptyPlan=await host("create",{terms});
      const openSailing=(await app.status()).plans.find(p=>p.hash===sailing)!;
      expect(openSailing.bundleRecovery).toBe(true);
      const hostSeat=openSailing.seats.find(s=>s.owner===openSailing.hostKey)!;
      const otherSeat=openSailing.seats.find(s=>s.owner!==openSailing.hostKey)!;
      const targets=[hostSeat.ref,...openSailing.slots.map(s=>s.ref)];
      await expect(host("refund",{parent:sailing,targets})).rejects.toThrow(/deadline/);
      const target=after.seats[0].ref;
      await expect(last("refund",{parent,target})).rejects.toThrow(/deadline/);
      vi.setSystemTime(closes+60000);
      await expect(host("refund",{parent:sailing,targets:[targets[0],targets[0]]})).rejects.toThrow(/distinct/);
      await expect(host("refund",{parent:sailing,targets:[targets[1],otherSeat.ref]})).rejects.toThrow(/same payment key/);
      const familyReturn=await family("refund",{parent:familyPlan,targets:familyTargets});
      expect(rows.some(r=>r.input.txHash===familyReturn && r.output.address===familyStatus.venue &&
        r.output.amount[0].quantity===String((maxCapacity*5+6)*1000000))).toBe(true);
      const returned=await host("refund",{parent:sailing,targets});
      expect(rows.some(r=>r.input.txHash===returned && r.output.address===openSailing.venue &&
        r.output.amount[0].quantity==="46000000")).toBe(true);
      const result=await app.status();
      expect(result.receipts.find(r=>r.hash===returned)?.consumed).toEqual(targets);
      expect(result.plans.find(p=>p.hash===sailing)?.seats.map(s=>s.ref)).toEqual([otherSeat.ref]);
      await expect(host("refund",{parent:sailing,targets})).rejects.toThrow(/no longer available/);
      const reserves=result.plans.find(p=>p.hash===emptyPlan)!.slots.map(s=>s.ref);
      const six=await host("refund",{parent:emptyPlan,targets:reserves});
      expect(rows.some(r=>r.input.txHash===six && r.output.address===openSailing.venue &&
        r.output.amount[0].quantity==="6000000")).toBe(true);
      const guest=JSON.parse(readFileSync(join(dir,target.split("#")[0]+".json"),"utf8")).address;
      const guestInputs=rows.filter(u=>u.output.address===guest && Number(u.output.amount[0].quantity)>=5000000);
      const asCbor=(u:UTxO)=>core.toTxUnspentOutput(u).toCbor();
      const recovery={action:"refund",parent,target,address:core.Address.fromBech32(guest).toBytes(),
        utxos:["unsupported-entry",asCbor(guestInputs[0])]};
      const scan=vi.spyOn(provider,"fetchAddressUTxOs");
      expect((await app.prepare(recovery as never)).outputs).toContainEqual({address:guest,label:"return",lovelace:"20000000",change:false});
      const reserved=guestInputs[1];
      const collateralUtxos=[asCbor(reserved)];
      const review=await app.prepare({...recovery,utxos:[...recovery.utxos,...collateralUtxos],collateralUtxos} as never);
      expect(scan).not.toHaveBeenCalled();
      scan.mockRestore();
      const body=core.Transaction.fromCbor(review.tx as never).body();
      const selected=(inputs:ReturnType<typeof body.inputs>)=>inputs.values().map(i=>i.transactionId()+"#"+i.index());
      expect(selected(body.collateral()!)).toContain(ref(reserved.input));
      expect(selected(body.inputs())).not.toContain(ref(reserved.input));
      expect(review.outputs).toContainEqual({address:guest,label:"return",lovelace:"20000000",change:false});
      await last("refund",{parent,target,utxos:recovery.utxos,collateralUtxos});
      const unspent=(await app.status()).plans.find(p=>p.hash===small)!;
      await last("refund",{parent:small,target:unspent.seats[0].ref});
      await treasury("refund",{parent:small,target:unspent.slots[1].ref});
      const closed=(await app.status()).plans.find(p=>p.hash===parent)!;
      expect(closed.seats).toHaveLength(0);
      expect(closed.pastSeats.filter(s=>s.outcome==="refund")).toHaveLength(1);
      // Historical records predate feeBps. Use the exact original datum and
      // script format with independent guest and host keys in this test ledger.
      const deployment=JSON.parse(readFileSync(join(dir,settingsHash+".json"),"utf8")).deployment;
      const legacyEscrow=new TxBuilder({provider,network:"preprod"}).scriptAddress(scriptFor(deployment));
      const oldParent="ab".repeat(32),oldJoin="cd".repeat(32);
      const oldHost=plan.venue;
      const hostKey=deserializeAddress(oldHost).pubKeyHash,guestKey=deserializeAddress(guest).pubKeyHash;
      const oldDeadline=Date.now()+900000;
      const sessions=[0,1].map(outputIndex=>({txHash:oldParent,outputIndex}));
      const originalSeat={txHash:oldJoin,outputIndex:0};
      const oldTerms={...plan.terms,closes:oldDeadline,early:oldDeadline+600000,late:oldDeadline+1200000};
      for(const input of sessions) rows.push({input,output:{address:legacyEscrow,amount:[{unit:"lovelace",quantity:"3000000"}],
        plutusData:serializeData(mConStr0([hostKey,20000000,oldDeadline]))}});
      rows.push({input:originalSeat,output:{address:legacyEscrow,amount:[{unit:"lovelace",quantity:"20000000"}],
        plutusData:serializeData(mConStr1([guestKey,[mConStr0([oldParent,0])],hostKey,20000000,oldDeadline]))}});
      const stamp={observed:Date.now(),created:Date.now()};
      writeFileSync(join(dir,oldParent+".json"),JSON.stringify({...stamp,action:"create",address:oldHost,hash:oldParent,proof:sessions,terms:oldTerms}));
      writeFileSync(join(dir,oldJoin+".json"),JSON.stringify({...stamp,action:"join",address:guest,hash:oldJoin,parent:oldParent,choices:["early"],proof:[originalSeat]}));
      const original=(await app.status()).plans.find(p=>p.hash===oldParent)!;
      expect(original.feeBps).toBe(0);
      expect(original.slots.every(s=>s.open && !s.joinable)).toBe(true);
      await expect(last("join",{parent:oldParent,choices:["early"]})).rejects.toThrow(/closed to new deposits/);
      await expect(last("refund",{parent:oldParent,target:ref(originalSeat)})).rejects.toThrow(/deadline/);
      vi.setSystemTime(oldDeadline+60000);
      await expect(host("refund",{parent:oldParent,targets:sessions.map(ref)})).rejects.toThrow(/separate transaction/);
      for(const [claim,input,owner,quantity] of [
        [last,originalSeat,guest,"20000000"],[host,sessions[0],oldHost,"3000000"],[host,sessions[1],oldHost,"3000000"]
      ] as const){
        const hash=await claim("refund",{parent:oldParent,target:ref(input)});
        expect(rows.some(r=>r.input.txHash===hash && r.output.address===owner && r.output.amount[0].quantity===quantity)).toBe(true);
      }
    }finally{rmSync(dir,{recursive:true,force:true});}
  },120000);
});

describe("Community Giveaway",()=>{
  it.runIf(hasBundledBlueprint())("reimburses one buyer after independent review and refunds short funding in full",async()=>{
    const dir=mkdtempSync(join(tmpdir(),"pledge-box-"));
    try{
      const {app,payer,rows}=testLedger(dir),unit=tokenUnits["Demo tUSDM"];
      const host=await payer(901),buyer=await payer(902),reviewer=await payer(903);
      const guest=await payer(904,{[unit]:"3000000000"}),other=await payer(905,{[unit]:"3000000000"});
      const addr=(n:number)=>rows.find(u=>u.input.txHash===String(n).padStart(64,"0"))!.output.address;
      const buyerAddress=addr(902),reviewerAddress=addr(903),guestAddress=addr(904),otherAddress=addr(905);
      await host("setup");
      const closes=Date.now()+600000,confirmBy=closes+600000;
      const boxTerms={kind:"giveaway",currency:"Demo tUSDM",title:"DRMZ Community Giveaway",place:"San Diego",boxA:"Mudwater",boxB:"Pudgy Penguins",capA:1300,capB:1300,buyer:buyerAddress,reviewer:reviewerAddress,closes,confirmBy};
      const create=()=>host("boxCreate",{boxTerms});
      await expect(host("boxCreate",{boxTerms:{...boxTerms,reviewer:buyerAddress}})).rejects.toThrow(/different/i);
      const parent=await create(),shortfall=await create(),abandoned=await create(),cancelled=await create();
      const pledge=(wallet:typeof guest,id:string,choice:number,support:number)=>wallet("boxJoin",{parent:id,choice,support});
      await pledge(guest,parent,0,800);await pledge(other,parent,1,800);await pledge(guest,parent,2,550);
      await pledge(other,shortfall,2,500);await pledge(other,abandoned,2,1350);
      await pledge(guest,cancelled,1,25);await expect(other("boxCancel",{parent:cancelled})).rejects.toThrow(/organizer/i);
      await host("boxCancel",{parent:cancelled});
      const receiptHash="ab".repeat(32),claim={parent,receiptHash,support:1250};
      await expect(buyer("boxClaim",claim)).rejects.toThrow();
      vi.setSystemTime(closes+10000);
      await expect(guest("boxJoin",{parent,choice:2,support:5})).rejects.toThrow();
      await expect(guest("boxClaim",claim)).rejects.toThrow(/buyer/i);
      await expect(buyer("boxClaim",{...claim,support:1301})).rejects.toThrow(/limit/i);
      await buyer("boxClaim",claim);
      await expect(buyer("boxPay",{parent,receiptHash})).rejects.toThrow(/reviewer/i);
      await expect(reviewer("boxPay",{parent,receiptHash:"aa".repeat(32)})).rejects.toThrow(/receipt/i);
      const tx=await reviewer("boxPay",{parent,receiptHash});
      const quantity=(hash:string,index:number)=>rows.find(u=>u.input.txHash===hash && u.input.outputIndex===index)?.output.amount.find(a=>a.unit===unit)?.quantity??"0";
      expect(quantity(tx,1)).toBe("1250000000");expect(quantity(tx,2)).toBe("12626262");
      expect(quantity(tx,3)).toBe("0");expect(quantity(tx,4)).toBe("800000000");expect(quantity(tx,5)).toBe("87373738");
      expect(rows.find(u=>u.input.txHash===tx && u.input.outputIndex===1)?.output.address).toBe(buyerAddress);
      expect(rows.find(u=>u.input.txHash===tx && u.input.outputIndex===4)?.output.address).toBe(otherAddress);
      expect(rows.find(u=>u.input.txHash===tx && u.input.outputIndex===5)?.output.address).toBe(guestAddress);
      await expect(reviewer("boxPay",{parent,receiptHash})).rejects.toThrow();
      const refund=await reviewer("boxReturn",{parent:shortfall});expect(quantity(refund,1)).toBe("500000000");
      await expect(guest("boxReturn",{parent:abandoned})).rejects.toThrow();
      vi.setSystemTime(confirmBy+10000);
      const expired=await guest("boxReturn",{parent:abandoned});expect(quantity(expired,1)).toBe("1350000000");
      expect((await app.status()).giveaways.map(p=>p.phase).sort()).toEqual(["cancelled","paid","returned","returned"]);
    }finally{rmSync(dir,{recursive:true,force:true});}
  },180000);
});

it.runIf(hasBundledBlueprint())("settles a 32-contribution giveaway within Preprod transaction limits",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"pledge-box-capacity-"));
  try{
    const {payer,rows}=testLedger(dir),unit=tokenUnits["Demo tUSDM"];
    const host=await payer(951),buyer=await payer(952),sponsor=await payer(953,{[unit]:"3000000000"});
    const addr=(i:number)=>rows.find(u=>u.input.txHash===String(i).padStart(64,"0"))!.output.address;
    const reviewer=addr(951),buyerAddress=addr(952);
    await host("setup");
    const closes=Date.now()+900000,confirmBy=closes+900000;
    const parent=await host("boxCreate",{boxTerms:{kind:"giveaway",currency:"Demo tUSDM",title:"Large meetup",place:"San Diego",boxA:"Mudwater",boxB:"VeeFriends",capA:1300,capB:1300,buyer:buyerAddress,reviewer,closes,confirmBy}});
    for(let i=0;i<32;i++)await sponsor("boxJoin",{parent,choice:i<28?2:1,support:50});
    await expect(sponsor("boxJoin",{parent,choice:0,support:1})).rejects.toThrow(/32 commitments/);
    vi.setSystemTime(closes+9000);
    const receiptHash="ee".repeat(32);
    await buyer("boxClaim",{parent,receiptHash,support:1300});
    const tx=await host("boxPay",{parent,receiptHash});
    expect(rows.filter(u=>u.input.txHash===tx).length).toBeGreaterThanOrEqual(35);
  }finally{rmSync(dir,{recursive:true,force:true});}
},240000);
