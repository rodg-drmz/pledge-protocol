import {meetupCurrency} from "../src/meetup-currency.ts"
import {meetupScheduleIssue} from "../src/meetup-schedule.ts"
export const meetupTemplate = {
  id:"template-meetup", template:true,
  terms:{kind:"meetup",category:"Networking",title:"San Diego Meetup",place:"San Diego",price:10,capacity:30,threshold:"attendance",target:20}
}
export const isMeetup = p => p?.terms?.kind==="meetup"
const phases={confirmable:"Ready for host confirmation",returnable:"Awaiting refunds",
  confirmed:"Paid to host",cancelled:"Cancelled · funds returned",returned:"Funds returned",unavailable:"Checking on-chain status"}

export function meetupProgress(p) {
  const t=p.terms, attendance=t.threshold==="attendance", funds=p.gross/1e6, currency=meetupCurrency(t)
  const current=attendance?p.seats:funds, open=p.phase==="open"
  const remaining=t.capacity-p.seats, seats=n=>n+" "+(n===1?"seat":"seats")
  const status=open?(p.qualifies?"Minimum met":attendance?seats(t.target-p.seats)+" to reach minimum":(t.target-funds)+" "+currency+" to reach goal"):phases[p.phase]
  const available=open?(remaining===0?"All seats reserved":seats(remaining)+" available"):"Registration closed"
  return `<div class="meetup-progress"><div><b>${attendance?seats(p.seats)+" pledged":funds+" "+currency+" pledged"}</b><span>${status}</span></div>
    <progress aria-label="${attendance?"Attendance minimum":"Funding goal"}" value="${Math.min(current,t.target)}" max="${t.target}"></progress>
    <small>${attendance?seats(t.target)+" minimum":"Goal of "+t.target+" "+currency+" · "+seats(p.seats)+" pledged"} · Capacity ${seats(t.capacity)}<br>${available}${attendance?" · "+funds+" "+currency+" pledged":""}</small></div>`

}

export function contributionSwitch(){
  return `<fieldset class="contribution-mode"><legend class="visually-hidden">Pledge type</legend>
        <label><input type="radio" name="mode" value="seats" checked><span>Reserve seats</span></label>
        <label><input type="radio" name="mode" value="sponsor"><span>Sponsor only</span></label></fieldset>`
}

export function meetupDetails(p,connected,{esc,stamp,inviteControls}) {
  const t=p.terms, currency=meetupCurrency(t), open=p.phase==="open"
  const remaining=t.capacity-p.seats, seatsOpen=open && remaining>0, sponsorOpen=open && p.sponsors<10
  const host=!!connected && connected.addr.slice(2,58)===p.hostKey
  const entries=p.entries.filter(e=>e.address===connected?.bech32)
  const closed=["cancelled","returned","confirmed"].includes(p.phase)
  const seats=n=>n+" "+(n===1?"seat":"seats")
  const goal=t.threshold==="attendance"?seats(t.target):t.target+" "+currency
  const status=open?(p.qualifies?(t.threshold==="attendance"?"Minimum met":"Funding goal met"):t.threshold==="attendance"?seats(t.target-p.seats)+" to reach minimum":(t.target-p.gross/1e6)+" "+currency+" to reach goal"):phases[p.phase]
  const refund=p.phase==="confirmed"?"The host received the payout and handles the booking and any later refunds.":
    ["cancelled","returned"].includes(p.phase)?"All contributions were returned to their original wallets.":
    p.phase==="returnable"?"The deadline passed. Anyone can start the refund for all contributors.":
    "If the host cancels or the goal is missed, contributions can be refunded in full. Pledge takes 1% when the host confirms."
  const mySeats=entries.reduce((total,entry)=>total+entry.seats,0)
  return `<section class="plan meetup-detail" data-parent="${p.hash}">
    <p class="event-meta">${esc(t.place)} · ${stamp(t.early)}</p>
    <div class="pledge-overview"><strong>${t.price} ${currency} <small>/ seat</small></strong><span>${open?(remaining?seats(remaining)+" available":"All seats reserved")+" · ":""}${status}</span></div>
    ${entries.length?`<p class="my-deposit"><b>Your pledge · ${entries.reduce((sum,e)=>sum+e.amount,0)/1e6} ${currency}</b><span>${mySeats?seats(mySeats):"Sponsorship"} · ${closed?phases[p.phase]:"Held for this Meetup"}</span></p>`:""}
    ${seatsOpen || sponsorOpen?`<form class="meetup-contribution" data-contribution="${seatsOpen?"seats":"sponsor"}">
      ${seatsOpen && sponsorOpen?contributionSwitch():""}
      ${seatsOpen?`<label class="amount-field">${entries.length?"Additional seats":"Seats for your party"}<select name="quantity">${Array.from({length:remaining},(_,i)=>`<option value="${i+1}">${i+1}</option>`).join("")}</select></label>`:""}
      ${sponsorOpen?`<label class="amount-field"${seatsOpen?" hidden":""}>Sponsorship in ${currency}<input name="support" type="number" min="5" max="10000" step="1" value="10" required ${seatsOpen?"disabled":""}></label>`:""}
      <div class="contribution-funds"><small data-funds aria-live="polite"></small><button hidden class="quiet" type="button" data-action="affordable-seats"></button></div>
      <button class="primary" type="submit">Review and Pledge</button></form>`:""}
    ${host&&p.phase==="confirmable"?'<button class="primary" data-action="meetupConfirm">Review host payout</button>':""}
    ${host&&p.stateRef?'<button class="secondary" data-action="meetupCancel">Cancel Meetup &amp; refund everyone</button>':""}
    ${p.phase==="returnable"?'<button class="primary" data-action="meetupReturn">Review everyone’s refunds</button>':""}
    <details class="pledge-terms"><summary>Event details &amp; refunds</summary>
      <dl><dt>Goal</dt><dd>${goal}</dd><dt>Pledged</dt><dd>${seats(p.seats)} of ${t.capacity} · ${p.gross/1e6} ${currency}</dd>
      <dt>Registration closes</dt><dd>${stamp(t.closes)}</dd><dt>Host confirms by</dt><dd>${stamp(t.confirmBy)}</dd>
      <dt>Host wallet</dt><dd title="${esc(p.venue)}">${esc(p.venue.slice(0,14))}…${esc(p.venue.slice(-8))}</dd></dl>
      ${!host && p.stateRef?"<p>The wallet that launched this Meetup can cancel and refund everyone before payout.</p>":""}
      <p>${refund}</p>${currency!=="tADA"?'<p>Each contribution includes 2 refundable tADA.</p>':""}
      ${["tUSDM","tUSDCx"].includes(currency)?`<p>This event accepts issuer ${currency}.</p>`:""}
      ${closed && /^[a-f0-9]{64}$/.test(p.receipt??"")?`<p><a class="text-link" href="https://preprod.cardanoscan.io/transaction/${p.receipt}" target="_blank" rel="noopener noreferrer">View ${p.phase==="confirmed"?"payout":"refund"} receipt ↗</a></p>`:""}
      <button class="quiet refresh-availability" data-action="refresh">Refresh availability</button></details>
    ${inviteControls(p)}</section>`
}

export function updateMeetupForm(form, resetCapacity=false) {
  const e=form.elements, meetup=e.kind.value==="meetup"
  for(const label of form.querySelectorAll("[data-for-mode]")) {
    const active=label.dataset.forMode===(meetup?"meetup":"flexible")
    label.hidden=!active
    for(const control of label.querySelectorAll("input,select")) control.disabled=!active
  }
  form.querySelector("[data-capacity-label]").textContent=meetup?"Capacity (1–30)":"Seats per session (2–12)"
  form.querySelector("[data-first-label]").textContent=meetup?"Event date":"First session"
  e.capacity.min=meetup?1:2
  e.capacity.max=meetup?30:12
  if(resetCapacity) e.capacity.value=meetup?30:4
  const currency=e.currency.value
  form.querySelector("[data-price-label]").textContent="Price per seat ("+currency+")"
  const attendance=e.threshold.value==="attendance"
  form.querySelector("[data-target-label]").textContent=attendance?"Minimum seats":"Funding goal in "+currency
  e.target.min=attendance?1:5
  e.target.max=attendance?e.capacity.value:100000
}

export function updateMeetupSchedule(form) {
  const e=form.elements, hint=form.querySelector("#meetup-schedule-hint")
  const schedule={closes:Date.parse(e.closes.value),confirmBy:Date.parse(e.confirmBy.value),early:Date.parse(e.early.value)}
  const active=e.kind.value==="meetup"
  const issue=active && Object.values(schedule).every(Number.isFinite) ? meetupScheduleIssue(schedule,Date.now()) : undefined
  let message=issue?.message || ""
  if (issue?.earliest) message+=" Earliest deadline: "+new Date(issue.earliest).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"})+"."
  for (const field of Object.keys(schedule)) {
    const invalid=issue?.field===field
    e[field].setCustomValidity(invalid?message:"")
    if (invalid) e[field].setAttribute("aria-invalid","true")
    else e[field].removeAttribute("aria-invalid")
  }
  hint.hidden=!active || !issue
  hint.textContent=active?message:""
  hint.classList.toggle("invalid",!!issue)
}
