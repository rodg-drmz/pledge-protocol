export function setupFaucet({call,account,verify,walletDialog,show}) {
  const dialog=document.querySelector("#faucet")
  const state=dialog.querySelector("#fund-state"), receipt=dialog.querySelector("#fund-receipt")
  const button=dialog.querySelector('[data-action="claim-funds"]')
  let available, previous, busy=false, generation=0, watch, error=""

  function render() {
    const delivered=previous?.confirmed
    receipt.hidden=!previous?.hash
    if(previous?.hash) receipt.href="https://preprod.cardanoscan.io/transaction/"+previous.hash
    else receipt.removeAttribute("href")
    button.disabled=busy || !!previous || available!==true
    button.textContent=busy?"Sending…":delivered?"Claimed":previous?"Claim pending":account()?"Claim test funds":"Connect wallet to claim"
    state.textContent=error || (delivered?"Funds delivered. Your next claim opens "+new Date(previous.next).toLocaleString()+".":
      previous?.accepted?"Submitted. Waiting for confirmation…":previous?"Checking your transaction on Preprod…":
      busy?"Preparing your claim…":available===false?"The faucet is awaiting a refill. Availability updates here automatically.":
      available===undefined?"Checking availability…":"")
  }
  function schedule() {
    clearTimeout(watch)
    if(!dialog.open || busy) return
    const delay=previous?.confirmed?Math.max(1000,previous.next-Date.now()+500):previous?12000:30000
    watch=setTimeout(()=>refresh(),delay)
  }
  async function refresh(reset=false) {
    const id=++generation, wallet=account()
    clearTimeout(watch)
    if(reset){available=previous=undefined;error="";render()}
    try {
      const [funds,last]=await Promise.all([call({action:"faucetStatus"}),wallet?call({action:"faucetReceipt",address:wallet.addr}):null])
      if(id!==generation || wallet!==account() || !dialog.open) return
      available=funds.known?!!funds.available.pack:undefined
      previous=last?.hash?last:undefined
      error=funds.known||previous?"":"Availability is temporarily unavailable. Checking again shortly."
    } catch {
      if(id!==generation || !dialog.open) return
      available=undefined;error="Couldn’t check the faucet. Trying again shortly."
    }
    render();schedule()
  }
  async function claim() {
    if(busy || previous || !available) return
    if(!account()) return walletDialog()
    const wallet=account()
    busy=true;error="";++generation;clearTimeout(watch);render()
    try {
      await verify(wallet)
      if(!dialog.open || wallet!==account()) return
      const result=await call({action:"faucetClaim",address:wallet.addr})
      if(wallet===account()) previous=result
    } catch(e) {
      if(wallet===account()) error=e?.message || "Couldn’t verify delivery. Check your receipt before trying again."
    } finally {
      busy=false
      if(dialog.open){render();schedule()}
    }
  }
  dialog.addEventListener("close",()=>{clearTimeout(watch);++generation})
  return {open(){show("faucet");refresh(true)},refresh,claim}
}
