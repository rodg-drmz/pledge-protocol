import {formatToken,tokenUnits} from "../src/meetup-currency.ts"

export function setupFaucet({call,account,verify,walletDialog,show}) {
  const dialog=document.querySelector("#faucet")
  const select=dialog.querySelector("#fund-asset"), state=dialog.querySelector("#fund-state")
  const submit=dialog.querySelector('[data-action="claim-funds"]'),receipt=dialog.querySelector("#fund-receipt")
  const address=dialog.querySelector("#fund-address"),copy=dialog.querySelector('[data-action="copy-faucet"]')
  let stock,previous,busy=false,refreshId=0,watch
  for(const [currency,unit] of Object.entries(tokenUnits)){
    const link=document.createElement("a")
    link.href="https://preprod.cardanoscan.io/token/"+unit
    link.textContent=currency+" asset ↗"; link.className="text-link";link.target="_blank";link.rel="noopener noreferrer"
    dialog.querySelector("#fund-policies").append(link,document.createTextNode("  "))
  }
  function render(){
    const wallet=account(), choice=select.value
    const coins=choice==="pack"?Object.keys(tokenUnits):choice==="tADA"?[]:[choice]
    dialog.querySelector("#fund-amount").textContent=["15 tADA",...coins.map(c=>"50 "+c)].join(" + ")
    dialog.querySelector("#fund-stock").textContent=stock?.known && stock.balances?
      "In the dispenser: "+Object.entries(stock.balances).map(([name,n])=>formatToken(n)+" "+name).join(" · "):""
    address.textContent=stock?.address??"";copy.hidden=!stock?.address
    for(const option of select.options){
      option.textContent=option.dataset.label??option.textContent
      option.dataset.label=option.textContent
      if(stock?.known&&!stock.available[option.value]) option.textContent+=" · refill needed"
    }
    receipt.hidden=!previous?.hash
    if(previous?.hash)receipt.href="https://preprod.cardanoscan.io/transaction/"+previous.hash
    submit.disabled=busy || !!previous || !stock?.available?.[choice]
    submit.textContent=busy?"Processing…":wallet?"Claim test funds":"Connect wallet to claim"
    state.textContent=previous?(previous.confirmed?"Funds delivered.":previous.accepted?"Submitted to Preprod. Checking confirmation…":"Delivery unverified. Checking the ledger…")+" Next claim: "+new Date(previous.next).toLocaleString()+".":
      !stock?"Checking faucet…":!stock.known?"Stock unavailable. Refresh to try again.":
      !stock.available[choice]?(Object.values(stock.available).some(Boolean)?"This selection needs a refill. Other selections are available.":"The dispenser needs a refill. See funding options below."):
      wallet?"Approve a message to verify your receiving address. The faucet pays the fee.":"Connect a wallet set to Preprod to receive this selection."
  }
  function schedule(){
    clearTimeout(watch)
    if(dialog.open && previous && !previous.confirmed)watch=setTimeout(()=>refresh(),12000)
  }
  async function refresh(reset=false){
    const id=++refreshId, wallet=account()
    if(reset){stock=previous=undefined;render()}
    try{
      const [funds,last]=await Promise.all([call({action:"faucetStatus"}),wallet?call({action:"faucetReceipt",address:wallet.addr}):null])
      if(id!==refreshId||wallet!==account()||!dialog.open)return
      stock=funds;previous=last?.hash?last:undefined;render();schedule()
    }catch(error){if(id===refreshId && dialog.open){state.textContent=error.message;schedule()}}
  }
  async function claim(){
    if(busy)return
    if(!account())return walletDialog()
    busy=true;select.disabled=true;render();const choice=select.value
    try{
      const wallet=await verify()
      if(typeof wallet.session.signData!=="function")throw Error("Use a wallet that supports signing a receiving-address message.")
      const challenge=await call({action:"faucetChallenge",address:wallet.addr,choice})
      const signature=await wallet.session.signData(wallet.addr,challenge.payload)
      if(wallet!==await verify()||!dialog.open) return
      const result=await call({action:"faucetClaim",address:wallet.addr,choice,signature,expires:challenge.expires,ticket:challenge.ticket})
      if(wallet!==account())return
      previous=result;render();schedule()
    }catch(error){
      busy=false;render()
      state.textContent=error?.info||error?.message||"Claim was interrupted. Refresh to check the receipt."
      return
    }finally{busy=false;submit.disabled=!!previous || !stock?.available?.[select.value];select.disabled=false}
    render()
  }
  select.onchange=render
  dialog.addEventListener("close",()=>{clearTimeout(watch);refreshId++})
  return {
    open(choice){select.value=Object.hasOwn(tokenUnits,choice)?choice:"pack";show("faucet");refresh(true)},
    refresh,claim,
    async copy(){try{await navigator.clipboard.writeText(address.textContent);copy.textContent="Copied"}catch{state.textContent="Select and copy the dispenser address below."}}
  }
}
