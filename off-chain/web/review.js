import {formatToken,meetupCurrency,tokenUnits} from "../src/meetup-currency.ts"

const ada=n=>formatToken(String(n))+" tADA"
const titles={join:"Pledge for seats",meetupJoin:"Reserve seats",create:"Publish your pledge",meetupCreate:"Publish your Meetup",
  settle:"Pay the session host",meetupConfirm:"Confirm and pay the host",refund:"Recover your funds",meetupCancel:"Cancel and refund guests",
  meetupReturn:"Return Meetup funds",setup:"Launch Pledge Settings",fundFees:"Open the fee balance",collectFees:"Collect protocol fees"}

function outputAmounts(o) {
  const amounts=[ada(o.lovelace)]
  for(const asset of o.assets??[]){
    const name=Object.keys(tokenUnits).find(k=>tokenUnits[k]===asset.unit)
    amounts.push(name?formatToken(asset.quantity)+" "+name:asset.quantity+" × "+asset.unit)
  }
  return amounts.join(" + ")
}

export function transactionReview(data,plan,draft,stamp) {
  const action=({flexCreate:"create",flexJoin:"join",flexRefund:"refund",flexSettle:"settle"}[data.action]??data.action), t=data.boxTerms??data.meetupTerms??data.terms??plan?.terms
  const rows=[["Network","Cardano Preprod"]]
  let title=titles[action], total, summary=draft.summary
  if(action.startsWith("box")){
    title={boxCreate:"Publish community giveaway",boxJoin:"Back a giveaway box",boxClaim:"Submit purchase receipt",boxPay:"Approve buyer reimbursement",boxCancel:"Cancel and refund",boxReturn:"Return all pledges"}[action]
    rows.push(["Funding closes",stamp(t.closes)],["Reimburse by",stamp(t.confirmBy)])
    if(action==="boxCreate"){rows.push(["Box A",t.boxA+" · up to "+t.capA+" Demo tUSDM"],["Box B",t.boxB+" · up to "+t.capB+" Demo tUSDM"],["Buyer",t.buyer],["Receipt reviewer",t.reviewer]);total=["Refundable reserve","4 tADA"]}
    if(action==="boxJoin"){rows.push(["Your choice",[t.boxA,t.boxB,"Either box"][data.choice]]);total=["You lock now",data.support+" Demo tUSDM + 2 tADA"]}
    if(action==="boxClaim" || action==="boxPay")total=["Buyer reimbursement",(data.support??plan.price/1e6)+" Demo tUSDM"]
  }else if(action==="flexSponsor"){
    const cur=meetupCurrency(t)
    title="Sponsor either date"
    rows.push(["Bookings close",stamp(t.closes)],["Seats reserved","None"],["Pledge fee on payout","1% from pledged funds"])
    total=["You lock now",data.support+" "+cur+(cur!=="tADA"?" + 2 tADA":"")]
    summary="The first full session to pay out receives your sponsorship. After bookings close, unused support can be returned to your wallet."+(cur!=="tADA"?" Your 2 tADA comes back on payout or refund.":"")
  }else if(action==="flexClose"){
    title="Return reserves and unused support"
    rows.push(["Host reserve",ada(draft.outputs.find(o=>o.label==="return").lovelace)],["Pledge fee","None"])
  }else if(action==="join" || action==="meetupJoin"){
    const flexible=action==="join", sponsor=!flexible && data.quantity===0
    const currency=meetupCurrency(t), quantity=data.quantity
    const price=(sponsor?data.support:quantity*t.price)+" "+currency
    title=sponsor?"Sponsor this Meetup":quantity===1?"Pledge for one seat":"Pledge for "+quantity+" seats"
    if(!sponsor)rows.push(["Price per seat",t.price+" "+currency])
    if(flexible){
      const either=data.choices.length===2
      rows.push(["Session",either?"Either time":stamp(t[data.choices[0]])])
      if(quantity>1)rows.push(["Your seats",data.together?"Keep together":"Can split across sessions"])
      rows.push(["Bookings close",stamp(t.closes)])
      summary=(either?"Your deposit can count toward either session. ":"Your deposit backs the selected session. ")+
        "A full group can pay the host. After bookings close, you can reclaim the deposit for any unused seats."
    }else{
      rows.push(["Event date",stamp(t.early)])
      if(currency!=="tADA")rows.push(["Refundable ADA","2 tADA per contribution"])
      summary=(sponsor?"You’re supporting the event without reserving a seat. ":"")+
        "The host can confirm after registration closes if the goal is met. Cancellation or a missed deadline allows a full refund."+
        (currency!=="tADA"?" Your 2 tADA comes back on payout or refund.":"")
    }
    rows.push(["Pledge fee on payout","1% from pledged funds"])
    total=["You lock now",price+(currency!=="tADA"?" + "+(flexible && data.together===false?2*quantity:2)+" tADA":"")]
  }else if(action==="create" || action==="meetupCreate"){
    const single=action==="meetupCreate"
    rows.push(["Seat price",t.price+" "+meetupCurrency(t)],["Capacity",t.capacity+(single?" seats":" seats per session")])
    if(single)rows.push(["Event date",stamp(t.early)],["Confirm by",stamp(t.confirmBy)],["Minimum to confirm",t.target+" "+(t.threshold==="attendance"?"seats":meetupCurrency(t))])
    else rows.push(["Session options",stamp(t.early)+" / "+stamp(t.late)])
    rows.push(["Bookings close",stamp(t.closes)])
    const balance=draft.outputs.find(o=>o.label==="balance")
    if(balance)rows.push(["Reusable fee balance",ada(balance.lovelace)])
    const reserves=single?3000000n:6000000n
    total=["You lock now",ada(reserves+BigInt(balance?.lovelace??0))]
    summary=single?"Your 3 tADA reserve opens registration. You receive it back on confirmation or cancellation. Pledge earns 1% on a successful payout.":
      data.action==="flexCreate"?"One 6 tADA reserve backs both dates. Each payout returns 3 tADA. The first payout includes the sponsorships. Unused support and reserves can be returned after bookings close.":"You lock 3 tADA for each session. A full session pays you and returns its reserve. After the deadline you can recover any unused reserve."
  }else if(action==="refund"){
    const recovery=draft.outputs.find(o=>o.label==="return")
    if(recovery)total=["Returned to your wallet",outputAmounts(recovery)]
    summary="This returns your selected deposits and reserves in one transaction. Your wallet pays the network fee. Pledge charges no recovery fee."
  }else if(action==="settle" || action==="meetupConfirm"){
    const payout=draft.outputs.find(o=>o.label==="payout"||o.label==="host")
    if(payout)total=["Host wallet receives",outputAmounts(payout)]
  }else if(action==="setup"){
    summary="This wallet will control the protocol pause setting and receive protocol fees. Check the Settings policy in the transaction details."
  }
  rows.push(["Network fee",ada(draft.fee)])
  if(BigInt(draft.collateral)>0n)rows.push(["Collateral if the script fails",ada(draft.collateral)])
  return {title,event:t?.title,rows,total,summary}
}

export function renderTransactionReview(draft,view,esc) {
  const row=([key,value],className="")=>`<div class="${className}"><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`
  return `${view.event?`<p class="review-event">${esc(view.event)}</p>`:""}<dl class="review-facts">
    ${view.rows.map(pair=>row(pair)).join("")}${view.total?row(view.total,"review-total"):""}</dl>
    <details class="review-details"><summary>Transaction details</summary><p>${esc(draft.summary)}</p>
      <ul>${draft.outputs.map(o=>`<li><b>${o.change?"Wallet change":"Output"} · ${esc(outputAmounts(o))}</b><code>${esc(o.address)}</code></li>`).join("")}</ul>
      <p>Transaction ID <code>${esc(draft.hash)}</code></p></details>
    <section class="review-summary" aria-label="Summary"><h3>Summary</h3><p>${esc(view.summary)}</p></section>`
}
