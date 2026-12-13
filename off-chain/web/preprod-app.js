import {activityImagePath} from "../src/activity-images.ts"
import {giveawayTemplate,isGiveaway,giveawayCard,giveawayCreateForm,giveawayDetails,giveawayRequest} from "./giveaways.js"
import {transactionReview,renderTransactionReview} from "./review.js"
import {availableFunds,contributionCost} from "./contribution-funds.js"
import {meetupCurrency,tokenUnits,isStableCurrency} from "../src/meetup-currency.ts"
import {meetupTemplate,contributionSwitch,isMeetup,meetupDetails,meetupProgress,updateMeetupForm,updateMeetupSchedule} from "./meetups.js"
import {defaultCapacity, minCapacity, maxCapacity} from "../src/match.ts"
import {sessionPayout} from "../src/plans.ts"
import {testerMeetup,hopnonymousMeetup,walletCollectionGroup,acceptsContribution,featuredOrder,preprodOutcomes} from "./catalog.js"
import {drawInviteQr,invitePoster} from "./invite-qr.js"
import {setupFaucet} from "./faucet.js"
import {initExamples, selectExample} from "./examples.js"
import {icon, categories} from "./art.js"
import {readPledgeItem, walletProviders, connectTestWallet, restoreTestWallet, verifyAccount, cardanoAddressToBech32} from "./wallet.js"

const $ = selector => document.querySelector(selector)
const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")
const money = n => Number(n)/1e6 + " tADA"
const stamp = t => new Date(t).toLocaleString(undefined, {dateStyle:"medium", timeStyle:"short"})
const day = t => new Date(t).toLocaleDateString(undefined, {weekday:"short", month:"short", day:"numeric"})
const short = value => value.slice(0,14) + "…" + value.slice(-7)
const presets = [
  ["Sports", "Pickleball Doubles", "Balboa Park", 5],
  ["Outdoors", "Sunset Sailing", "San Diego Bay", 20],
  ["Art", "Pottery Workshop", "North Park", 12],
  ["Music", "Acoustic Jam", "Ocean Beach", 5],
  ["Food", "Fresh Pasta Class", "Little Italy", 15],
  ["Learning", "Creative Coding", "East Village", 8]
].map(([category,title,place,price]) => ({id:"template-"+category, template:true, terms:{category,title,place,price}}))

const templates=[giveawayTemplate,meetupTemplate,...presets]

let faucet, connected, review, ledger, ready=false, signing=false, connecting=false, refreshing
const walletChoiceKey="pledge:preprod:wallet"
let preferredWallet=null, restoring=false, connectionAttempt=0, discoveryTimer, storageWritable=true
function readWalletChoice() {
  if (!storageWritable) return preferredWallet
  try { return localStorage.getItem(walletChoiceKey) } catch { return preferredWallet }
}
function rememberWallet(key) {
  preferredWallet=key
  try {
    if (key===null) localStorage.removeItem(walletChoiceKey)
    else localStorage.setItem(walletChoiceKey,key)
  } catch { storageWritable=false }
}
const restartNotice="The local Pledge server needs a restart to review 1% pledges. Restart it with ./pledge web, then choose Review reserves again here."
let networkState="Checking Demeter…", filter="All", providers=[], waiting, stopPolling=0, statusTimer
const savedKey="pledge:preprod:saved"
function readBookmarks() {
  try {
    const ids=JSON.parse(readPledgeItem(localStorage,"preprod:saved") || "[]")
    return new Set(Array.isArray(ids)?ids.filter(id=>typeof id==="string"):[])
  } catch { return new Set() }
}
let saved=readBookmarks()

function show(id) {
  const dialog = document.getElementById(id)
  dialog.querySelector(".notice")?.remove()
  if (!dialog.open) dialog.showModal()
}
function message(text) {
  const dialog = [...document.querySelectorAll("dialog:modal")].find(d => d.matches(":focus-within")) ||
    [...document.querySelectorAll("dialog:modal")].at(-1)
  if (dialog) {
    let note = dialog.querySelector(".notice")
    if (!note) {
      note = document.createElement("p")
      note.className="notice"
      note.setAttribute("role","status")
      dialog.querySelector(".content").append(note)
    }
    note.textContent=text
    note.scrollIntoView({block:"nearest"})
  }
  $("#status").textContent=text
  clearTimeout(statusTimer)
  statusTimer=setTimeout(()=>$("#status").textContent="",8000)
}
async function call(data) {
  const response=await fetch(location.pathname.startsWith("/pledge/")?"/pledge/chain":"/chain",data?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}:{})
  const result=await response.json()
  if (!response.ok) {
    const error=Error(result.error || "Preprod server unavailable.")
    error.fundingCurrency=result.fundingCurrency
    error.collateralAmount=result.collateralAmount
    error.reviewChanged=response.status===409 && result.reviewChanged===true
    throw error
  }
  return result
}

const activities = () => [...(ledger?.plans??[]), ...(ledger?.meetups??[]),...(ledger?.giveaways??[])]
const templatesAndPlans = () => [...activities().map(p=>({...p,id:p.hash})), ...templates]
const isPlanLink = hash => /^#(?:invite|relaunch)\//.test(hash)
const tab = () => document.body.dataset.page==="protection"?"protection":isPlanLink(location.hash)?"discover":
  ({"#how":"how","#community-giveaway":"discover","#discover":"discover","#mine":"mine","#saved":"saved"}[location.hash] || "how")
const seatCount = p => isMeetup(p)?(p.seats??0):(p.seats??[]).reduce((sum,s)=>sum+(s.quantity??1),0)
const seatLabel = n => n===1?"1 seat":n+" seats"

const sessionName = {early:"Early", late:"Late"}
const choiceLabel = {early:"Early only",late:"Late only",either:"Either time"}
const choiceOf = choices => choices.length===2 ? "either" : choices[0]

export function livePlan(plans=activities()) {
  return plans.find(p=>p.hash===hopnonymousMeetup)
}

function coverPhoto(terms) {
  if(terms.kind==="giveaway") return `<img class="activity-photo" src="${activityImagePath(terms)}" width="1200" height="600" alt="">`
  const {category}=terms
  return `<pledge-photo class="activity-photo" category="${esc(category)}" aria-hidden="true"></pledge-photo>`
}

function updateSpotlight() {
  const plan=livePlan()
  const {title,place,category,price}=plan?.terms || {title:"DRMZ Meetup",place:"Hopnonymous",category:"Learning",price:10}
  const seats=plan ? progressRows(plan) : '<p class="example-rule">A single-date Meetup with a 20-seat minimum and room for 30.</p>'
  const action=plan ? `<button class="spotlight-link" data-open="${plan.hash}">View pledge ${icon("arrow")}</button>` : `<a class="spotlight-link" href="/pledge/invite/${hopnonymousMeetup}">View pledge ${icon("arrow")}</a>`
  $("#spotlight").innerHTML=`<div class="invite-frame"><div class="invite-image">${coverPhoto({category})}
    <span class="window-label">${plan && acceptsContribution(plan)?"Open on Preprod":"Preprod Meetup"}</span><div class="invite-caption">
    <span>${icon("pin")}${esc(place)}</span><h2>${esc(title)}</h2></div></div>
    <div class="invite-body">${seats}<div class="invite-bottom"><span><b>${price} ${meetupCurrency(plan?.terms)}</b> / seat</span>${action}</div></div></div>`
}

// Unassigned flexible seats are eligible for either row. Only a disjoint roster can pay out.
export function sessionProgress(plan, receipts=[]) {
  const capacity=plan.terms?.capacity??defaultCapacity
  const open=new Set(plan.slots.filter(s=>s.open).map(s=>s.slot))
  const matched=new Set(plan.slots.flatMap(s=>s.open?s.roster:[]))
  const quantity=new Map(plan.seats.map(s=>[s.ref,s.quantity??1]))
  const single={early:[],late:[]}, flexibleParties=[]
  for (const seat of plan.seats) {
    if (matched.has(seat.ref)) continue
    const available=seat.choices.filter(slot=>open.has(slot))
    if (available.length===1) single[available[0]].push(seat.quantity??1)
    if (available.length===2) flexibleParties.push(seat.quantity??1)
  }
  const flexible=flexibleParties.reduce((sum,n)=>sum+n,0)
  const sessions=plan.slots.map(slot=>{
    const receipt=slot.outcome?{action:slot.outcome,hash:slot.receipt}:receipts.find(r=>r.parent===plan.hash && r.observed && r.consumed?.includes(slot.ref))
    const rosterSeats=slot.roster.reduce((total,ref)=>total+(quantity.get(ref)??1),0)
    const ready=rosterSeats===capacity
    // Track whole-party combinations, including partial progress. A shared pair
    // must never light just one dot when only one seat remains.
    let counts=new Set([rosterSeats])
    const include=n=>{
      for (const used of [...counts]) if (used+n<=capacity) counts.add(used+n)
    }
    single[slot.slot].forEach(include)
    let count=Math.max(...counts)
    if (slot.open) flexibleParties.forEach(include)
    const shared=Math.max(...counts)-count
    const remaining=capacity-count-shared
    let status=remaining===1?"1 more person needed":remaining+" more people needed"
    if (!slot.open) {
      count=receipt?.action==="settle"?capacity:0
      status=receipt?.action==="settle"?"Paid to host":receipt?.action==="refund"?"Reserve returned":"Closed"
    } else if (plan.expired) {
      status="Booking closed"
    } else if (plan.feeBps===0 && !ready) {
      status="Closed to new deposits"
    } else if (ready) {
      status="Ready for payout"
    }
    return {...slot,ready,count,shared,eligible:count+shared,status,payoutReceipt:!slot.open && receipt?.action==="settle"?receipt.hash:undefined}
  })
  return {sessions,flexible,capacity}
}

function progressRows(p,full=false) {
  if (isMeetup(p)) return meetupProgress(p)
  const {sessions,flexible,capacity}=sessionProgress(p,ledger?.receipts)
  const mine=p.seats.filter(s=>s.owner===connected?.addr.slice(2,58))
  return `<div class="session-progress">${sessions.map(s=>{
    const matched=full && !p.expired && mine.some(seat=>s.roster.includes(seat.ref))
    const time=full?stamp(p.terms[s.slot]):new Date(p.terms[s.slot]).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"})
    const payout=full && s.open && !p.expired && s.ready
    return `<div class="progress-line"><span class="session-label">${sessionName[s.slot]} <small>${time}</small></span>
      <span class="count-track"><span class="seat-dots" aria-hidden="true">${Array.from({length:capacity},(_,i)=>'<i class="'+(i<s.count?'filled':i<s.eligible?'shared-seat':'')+'"></i>').join("")}</span>
      <b>${s.eligible}/${capacity}${s.shared?" eligible":""}</b></span><span class="session-status">${s.status}${matched?" · Includes you":""}</span>
      ${payout?`<button class="quiet" data-action="settle" data-slot="${s.slot}">Review payout</button>`:""}
      ${full && s.payoutReceipt?`<p class="session-receipt"><a href="https://preprod.cardanoscan.io/transaction/${s.payoutReceipt}" target="_blank" rel="noreferrer">View host payout ↗</a> · Ask the host for the venue confirmation.</p>`:""}</div>`
  }).join("")}
    ${flexible?`<div class="flex-pool"><i class="shared-seat" aria-hidden="true"></i><span>${flexible} flexible seat${flexible===1?"":"s"} · ${p.expired?"Booking closed. Unspent deposits can be recovered.":flexible===1?"Shown for both times. It can pay for one seat.":"Eligible at either time. Seats pledged together stay in one session."}</span></div>`:""}
  </div>`
}

function exampleReferences(p,label) {
  const currency=meetupCurrency(p.terms)
  const contract=ledger?.meetupEscrows?.[currency] ?? (currency==="tADA"?ledger?.meetupEscrow:currency==="tUSDM"?ledger?.usdmEscrow:null)
  const explorer="https://preprod.cardanoscan.io"
  return `<details class="example-references"><summary>${esc(label)}</summary><div>
    <a href="${explorer}/transaction/${esc(p.hash)}" target="_blank" rel="noopener noreferrer">View Meetup launch ↗</a>
    ${contract?`<a href="${explorer}/address/${esc(contract)}" target="_blank" rel="noopener noreferrer">Meetup contract ↗</a>`:""}</div></details>`
}

function card(p,featured=false,references="") {
  const giveaway=isGiveaway(p)
  if(giveaway && !p.template)return giveawayCard(p,{esc,icon,coverPhoto,saved})
  const {title, category, place, price, early, late}=p.terms
  let schedule
  if(giveaway) schedule="Which box would you fund?"
  else if(isMeetup(p)) schedule=p.template?"Choose one Meetup date":stamp(early)
  else if(p.template) schedule="Choose two session times"
  else schedule=day(early)===day(late)?day(early):day(early)+" / "+day(late)
  const id=p.id??p.hash
  const hasDeposit=!p.template && !isMeetup(p) && connected && p.seats.some(s=>s.owner===connected.addr.slice(2,58))
  const viewLabel=isMeetup(p)?"View Meetup":p.expired && hasDeposit?"Recover my deposit":p.expired?"View result & recovery":"View sessions"
  const receipt=isMeetup(p) && ["confirmed","cancelled","returned"].includes(p.phase) && /^[0-9a-f]{64}$/.test(p.receipt??"")?
    `<a class="text-link receipt-link" href="https://preprod.cardanoscan.io/transaction/${p.receipt}" target="_blank" rel="noopener noreferrer">${p.phase==="confirmed"?"View payout":"View refund"} ↗</a>`:""
  return `<article class="${p.template?"template-card":featured?"featured-pledge":""}">
    <div class="cover">${coverPhoto(p.terms)}<span class="badge">${p.template?"Template":isMeetup(p)?"Single date":p.partySeats?"Two dates":"Previous pilot"} · ${esc(category)}</span>
      <button class="save" data-save="${id}" aria-label="${saved.has(id)?"Unsave":"Save"} ${esc(title)}" aria-pressed="${saved.has(id)}">${icon("bookmark")}</button></div>
    <div class="info"><div class="row"><h3><button data-open="${id}">${esc(p.label??title)}</button></h3>${giveaway?"":`<strong>${price} <small>${meetupCurrency(p.terms)} / seat</small></strong>`}</div>
    <p>${icon("pin")}${esc(place)}</p><p>${icon(giveaway?"group":"calendar")}${schedule}</p>
    ${giveaway?`<p>${esc(p.terms.boxA)} or ${esc(p.terms.boxB)}</p>`:""}
    ${p.template?`<button type="button" class="foot" data-open="${id}">${icon("group")}Host this activity${icon("arrow")}</button>`:progressRows(p)+`<div class="view-sessions"><button class="invite-action" data-open="${id}">${viewLabel} ${icon("arrow")}</button>${receipt}</div>`}
    ${references}</div></article>`
}
function render() {
  const view=tab(), q=$(".search input").value.trim().toLowerCase(), sort=$(".sort select").value
  const guide=view==="how", protection=view==="protection"
  for (const link of document.querySelectorAll("#site-nav a, .catalog-nav a")) {
    const section=link.closest("#site-nav") && !protection ? (guide?"how":"discover") : view
    if (link.hash==="#"+section) link.setAttribute("aria-current","page")
    else link.removeAttribute("aria-current")
  }
  $("#hero").hidden=!guide
  $("#process").hidden=!guide
  $("#catalog").hidden=guide || protection
  const titles={protection:"How your pledge is protected",how:"How it works",discover:"Discover pledges",mine:"My pledges",saved:"Saved pledges"}
  document.title=titles[view]+" · Pledge"
  if (guide) {
    const outcomes=preprodOutcomes(ledger?.meetups??[])
    $("#outcome-list").innerHTML=outcomes.map(p=>card(p,false,exampleReferences(p,"On-chain details"))).join("")
    const tester=(ledger?.meetups??[]).find(p=>p.hash===testerMeetup)
    $("#tester-references").innerHTML=tester?exampleReferences(tester,tester.terms.title):""
    $("#preprod-outcomes").hidden=!outcomes.length && !tester
  }
  if (guide || protection) return
  const browsing=view==="discover"
  $("#heading").textContent=titles[view]
  $("#catalog-intro").textContent=browsing?"Join an open plan or start one from a template.":
    view==="mine"?"Events you host, attend or sponsor.":"Activities you’ve bookmarked on this device."
  $("[data-saved-count]").textContent=saved.size || ""
  $("#chips").innerHTML=categories.map(c=>`<button data-filter="${c}" aria-pressed="${filter===c}">${icon(c)}${c}</button>`).join("")
  const list=templatesAndPlans().filter(p=>
    (browsing ? p.template || acceptsContribution(p) : view==="saved"?saved.has(p.id):walletCollectionGroup(p,connected)) &&
    (filter==="All" || filter===p.terms.category) && (p.terms.title+" "+p.terms.place).toLowerCase().includes(q)
  )
  const featured=featuredOrder(activities())
  const rank=p=>p.hash===featured[0]?0:p.hash===featured[1]?1:2
  list.sort((a,b)=>(browsing && sort==="featured"?rank(a)-rank(b):0) || (sort==="price"?(a.terms.price??0)-(b.terms.price??0):
    sort==="full"?seatCount(b)-seatCount(a):(a.terms.early || 0)-(b.terms.early || 0)))
  const empty=q || filter!=="All"?'No matching pledges. <button data-action="reset">Clear filters</button>':
    view==="saved"?"Use the bookmark on a pledge to save it here.":connected?"Your hosted pledges and active deposits will appear here.":
    '<button data-action="wallet">Connect your wallet</button> to see your pledges.'
  const published=list.filter(p=>!p.template), templates=list.filter(p=>p.template)
  if(view==="mine") {
    const sections=[["active","Active pledges"],["recovery","Awaiting refunds"],["past","Past pledges"]]
    $("#results").innerHTML=sections.map(([group,label])=>{
      const rows=published.filter(p=>walletCollectionGroup(p,connected)===group)
      return rows.length?`<h2 class="grid-heading">${label}</h2>`+rows.map(p=>card(p)).join(""):""
    }).join("") || `<div class="empty">${empty}</div>`
    return
  }
  const hostHeading=browsing && templates.length?'<h2 class="grid-heading">Host from a template</h2>':""
  const openHeading=browsing?'<h2 class="grid-heading">Open for pledges</h2>':""
  const noOpen=!ledger || ledger.sharedUnavailable ? (networkState.startsWith("Checking")?"Checking open pledges…":"Live availability is unavailable. Refresh to try again.") :
    q || filter!=="All"?empty:"No pledges are open right now."
  $("#results").innerHTML=openHeading + (published.map(p=>card(p,browsing && published.length===1)).join("") ||
    (browsing?`<div class="empty">${noOpen}</div>`:"")) +
    hostHeading + templates.map(p=>card(p)).join("") || '<div class="empty">'+empty+'</div>'

}
function detail(title,body,cover="") {
  $("#detail").innerHTML=`<button class="close" aria-label="Close" data-action="cancel">${icon("close")}</button>${cover}<div class="content"><h2 id="detail-title">${esc(title)}</h2>${body}</div>`
  show("detail")
}
function inviteControls(pledge) {
  const url=new URL("/pledge/invite/"+pledge.hash,ledger?.shareOrigin||location.origin)
  return `<div class="invite"><button type="button" class="quiet" data-action="open-share" data-url="${esc(url.href)}" aria-haspopup="dialog">Share invite</button></div>`
}

function openShare(url,title) {
  const dialog=$("#invite-qr"), canvas=dialog.querySelector("canvas"), download=$("#qr-download")
  const local=["localhost","127.0.0.1","[::1]"].includes(new URL(url).hostname)
  $("#qr-title").textContent=title
  $("#qr-link").value=url
  $("#qr-help").textContent=local?"This local invite opens only on this device.":"Scan to open this pledge."
  dialog.querySelector('[data-action="share-invite"]').hidden=local || !navigator.share
  canvas.hidden=download.hidden=local
  if(!local){
    try {
      drawInviteQr(canvas,url)
      download.href=invitePoster(canvas,title).toDataURL("image/png")
      download.download="pledge-"+new URL(url).pathname.split("/").at(-1).slice(0,12)+".png"
    }catch{
      canvas.hidden=download.hidden=true
      $("#qr-help").textContent="Copy the invite link below."
    }
  }
  show("invite-qr")
}
async function openInvite() {
  const hash=location.hash
  if (!isPlanLink(hash)) return
  const id=hash.split("/")[1]
  if (!/^[a-f0-9]{64}$/i.test(id)) {
    detail("Invalid invite",'<p>Ask the host to copy a fresh invite from the pledge.</p>')
    await refresh()
    return
  }
  detail("Opening your invite",'<p role="status">Checking the pledge and its available sessions on Preprod…</p>')
  await refresh()
  if (location.hash!==hash || !$("#detail").open) return
  const p=activities().find(p=>p.hash===id.toLowerCase())
  if (p) return viewPlan(p)
  detail(ledger?"Pledge unavailable":"Couldn’t load this invite",ledger?
    "<p>The Preprod server could not find that pledge. Check the invite with the host.</p>":
    '<p>Pledge needs a connection to Preprod to check this invite.</p><button class="secondary" data-action="retry-invite">Retry invite</button>')
}
export function recoveryPanel(p,wallet) {
  if(p.sharedReserve && p.expired){
    const cur=meetupCurrency(p.terms), mine=p.seats.filter(s=>s.owner===wallet?.addr.slice(2,58))
    const groups=new Map()
    for(const seat of mine){
      if(!groups.has(seat.address))groups.set(seat.address,[])
      groups.get(seat.address).push(seat)
    }
    const close=p.headRef?`<button class="secondary" data-action="flexClose">Return ${p.open===3?6:3} tADA reserve${p.sponsors.length?" and sponsorships":""}</button>`:""
    const reclaim=[...groups.values()].map(group=>{
      const amount=group.reduce((n,s)=>n+s.quantity*p.terms.price,0)
      return `<button class="primary" data-action="refund" data-targets="${group.map(s=>s.ref).join(",")}">Recover ${amount} ${cur}${isStableCurrency(cur)?" + "+2*group.length+" tADA":""}</button>`
    }).join("")
    return close || reclaim?`<section class="my-deposit"><b>Recovery available</b>${reclaim}${close}</section>`:""
  }
  if (!p.expired || !wallet) return ""
  const owner=wallet.addr.slice(2,58)
  const claims=p.seats.filter(s=>s.owner===owner).map(s=>({ref:s.ref,amount:p.terms.price*(s.quantity??1),label:(s.quantity??1)>1?seatLabel(s.quantity)+" together":"Seat deposit"}))
  if (p.hostKey===owner || p.venue===wallet.bech32) {
    for (const s of p.slots.filter(s=>s.open)) claims.push({ref:s.ref,amount:3,label:sessionName[s.slot]+" host reserve"})
  }
  if (!claims.length) return ""
  const total=claims.reduce((sum,c)=>sum+c.amount,0)
  const lines=claims.map(c=>`<span>${c.label} · ${c.amount} tADA</span>`).join("")
  const buttons=p.bundleRecovery?
    `<button class="primary" data-action="refund" data-targets="${claims.map(c=>c.ref).join(",")}">Review recovery of ${total} tADA</button>`:
    claims.map(c=>`<button class="secondary" data-action="refund" data-target="${c.ref}">Review ${c.label.toLowerCase()} · ${c.amount} tADA</button>`).join("")
  const rule=p.bundleRecovery || claims.length===1?"One wallet signature and one network fee.":`This pledge’s original contract requires ${claims.length} separate transactions. Confirm each recovery before starting the next.`
  return `<section class="my-deposit"><b>${total} tADA available to recover</b>${lines}<p>${rule} Pledge charges no recovery fee.</p>${buttons}</section>`
}
function viewPlan(p) {
  if (!p) return
  const t=p.terms
  const capacity=t.capacity??defaultCapacity
  const cover='<div class="banner">'+coverPhoto(t)+'</div>'
  if(isGiveaway(p))return detail(t.title,giveawayDetails(p,connected,{esc,stamp,inviteControls}),cover)
  const where=`<p class="location">${icon("pin")}${esc(t.place)} · ${t.price} ${meetupCurrency(t)} per seat</p>`
  if (p.template) {
    detail(p.label??t.title, where+`<p>${isMeetup(p)?"Choose your event name, venue and dates. Host a single Meetup with sponsorships or offer guests two session times.":"Pick two times and publish your own pledge on Preprod."}</p>
      <button class="primary" data-use="${p.id}">Create this pledge</button>`,cover)
    return
  }
  if (isMeetup(p)) {
    detail(t.title,meetupDetails(p,connected,{esc,stamp,inviteControls}),cover)
    refreshContributionFunds()
    return
  }
  const owner=connected?.addr.slice(2,58)
  const mine=p.seats.filter(s=>s.owner===owner)
  const previous=(p.pastSeats??[]).filter(s=>s.owner===owner)
  const allowed=p.slots.filter(s=>s.joinable).map(s=>s.slot)
  const canJoin=p.partySeats && p.feeBps===100 && allowed.length>0 && (p.sharedReserve || (!mine.length && !previous.length)) && !p.expired
  const choices=allowed.length===2?[...allowed,"either"]:allowed
  const currency=meetupCurrency(t),canSponsor=p.sponsorshipOpen
  const supporting=p.sponsors?.filter(e=>e.address===connected?.bech32).reduce((n,e)=>n+e.amount/1e6,0)
  const depositRow=(seat,status,hash)=>{
    const n=seat.quantity??1
    return `<div class="my-deposit"><b>Your ${t.price*n} ${currency} deposit</b><span>${seatLabel(n)}${n>1?" together":""} · ${status}</span>
      ${hash?`<a href="https://preprod.cardanoscan.io/transaction/${hash}" target="_blank" rel="noreferrer">View receipt ↗</a>`:""}</div>`
  }
  const depositState=[
    ...mine.map(s=>depositRow(s,choiceLabel[choiceOf(s.choices)]+" · "+(p.expired?"Available to recover":"Funded on Preprod"),s.ref.split("#")[0])),
    ...previous.map(s=>depositRow(s,s.outcome==="refund"?"Returned to your wallet":s.session?"Paid for the "+s.session+" session":"Deposit spent · outcome unverified",s.receipt))
  ].join("")
  const retired=!p.partySeats
  const policy=retired?`<div class="recovery-panel"><h3>Archived pledge</h3><p>Registration is closed. Original recovery terms apply.</p></div>`:
    `<p>${p.sharedReserve?"Each full session pays 99% to the host and 1% to Pledge in "+currency+". The first payout includes all sponsorships. Each payout returns 3 tADA of the host reserve.":payoutCopy(t.price,capacity)}</p>`
  detail(t.title,`<section class="plan" data-parent="${p.hash}">${where}
    <p class="booking-rule"><b>Flexible dates · ${capacity} seats per session</b> · Pledging ${p.expired?"closed":"closes"} ${stamp(t.closes)}.</p>
    ${recoveryPanel(p,connected)}${depositState}
    ${p.expired && !connected && (p.seats.length || p.slots.some(s=>s.open))?'<button class="primary" data-action="wallet">Connect wallet to check recovery</button>':""}
    ${supporting?`<p class="my-deposit">Your sponsorship · ${supporting} ${currency}</p>`:""}
    ${canJoin && canSponsor?contributionSwitch():""}
    ${canJoin?`<div data-reserve-panel>${p.partySeats?`<div class="party-size"><label>How many seats? <select name="quantity">${Array.from({length:Math.max(p.room.early,p.room.late,p.room.eitherSplit)},(_,i)=>`<option value="${i+1}">${seatLabel(i+1)}</option>`).join("")}</select></label>
      <label class="party-together" hidden><input type="checkbox" name="together" checked> Keep our seats together</label></div>`:"<p>This invite accepts one seat per wallet.</p>"}
      <fieldset class="time-choice"><legend>When can you go?</legend>
      <div class="time-options">${choices.map(choice=>`<label><input type="radio" name="availability" value="${choice}"><span>${choiceLabel[choice]}${choice==="either"?"":`<small>${stamp(t[choice])}</small>`}</span></label>`).join("")}</div>
      </fieldset>
      <p class="choice-summary" aria-live="polite">Choose your availability to review one ${t.price} ${currency} deposit.</p>
      <div class="contribution-funds"><small data-flexible-funds aria-live="polite"></small></div>
      <button class="primary" data-action="join" disabled>Review and Pledge</button></div>`:""}
    ${canSponsor?`<form data-contribution="sponsor" class="meetup-contribution" ${canJoin?"hidden":""}>
      <label class="amount-field">Sponsorship in ${currency}<input name="support" type="number" min="5" max="10000" required step="1" value="10"></label>
      <small>Back either date. The first full session to pay out receives your support.</small>
      <div class="contribution-funds"><small data-funds aria-live="polite"></small></div>
      <button class="primary" type="submit">Review and Pledge</button></form>`:""}
    ${progressRows(p,true)}
    <details class="pledge-terms"><summary>Pledge details &amp; refunds</summary>
      <p>${p.expired?"Owners can recover unused deposits and reserves.":"A full session can pay the host before booking closes. After the deadline you can recover unused seats."} The host handles the booking.</p>
      ${policy}<button class="quiet refresh-availability" data-action="refresh">Refresh availability</button></details>
    ${!retired?inviteControls(p):""}</section>`, cover)
  refreshContributionFunds()
}

const detailBalances=new WeakMap()
function displayContributionFunds(form) {
  const plan=form.closest(".plan"), p=activities().find(p=>p.hash===plan.dataset.parent)
  if(!p)return
  const seats=(form.elements.mode?.value ?? form.dataset.contribution)==="seats"
  form.dataset.contribution=seats?"seats":"sponsor"
  for(const [field,active] of [[form.elements.quantity,seats],[form.elements.support,!seats]]){
    if(field){field.disabled=!active; field.closest("label").hidden=!active}
  }
  const amount=seats?Number(form.elements.quantity.value)*p.terms.price:Number(form.elements.support.value)
  const valid=Number.isSafeInteger(amount) && amount>0 && (seats || form.elements.support.validity.valid)
  const currency=meetupCurrency(p.terms)
  const cost=valid?contributionCost(currency,amount,detailBalances.get(plan),seats?p.terms.price:undefined):{}
  form.querySelector("[data-funds]").textContent=valid?[cost.total,cost.text].filter(Boolean).join(" · "):""
  form.querySelector('[type="submit"]').disabled=!valid || !!cost.shortage
  const fewer=form.querySelector('[data-action="affordable-seats"]')
  if(fewer){
    fewer.hidden=!(cost.shortage===currency && cost.affordableSeats>0)
    if(!fewer.hidden){
      fewer.value=String(cost.affordableSeats)
      fewer.textContent="Use "+seatLabel(cost.affordableSeats)
    }
  }
}
async function refreshContributionFunds() {
  const plan=$("#detail[open] .plan")
  if(!plan)return
  const forms=plan.querySelectorAll("[data-contribution]")
  forms.forEach(displayContributionFunds)
  const account=connected
  const flexible=plan.querySelector("[data-flexible-funds]")
  if((!forms.length && !flexible) || !account || (!account.session.getUtxos && !account.session.getBalance))return
  try {
    const balances=await availableFunds(account.session)
    if(!plan.isConnected || account!==connected)return
    detailBalances.set(plan,balances)
    forms.forEach(displayContributionFunds)
    if(flexible)updateChoice(plan)
  }catch{ /* Wallet integrations without balance access can still request a ledger review. */ }
}
function updateChoice(plan) {
  const button=plan.querySelector('[data-action="join"]')
  const p=activities().find(p=>p.hash===plan.dataset.parent)
  if (!button || !p) return
  const quantity=Number(plan.querySelector('[name=quantity]')?.value??1)
  const together=plan.querySelector('[name=together]')?.checked??true
  const toggle=plan.querySelector(".party-together")
  if (toggle) toggle.hidden=quantity===1
  const total=p.terms.price*quantity
  let choice
  for (const radio of plan.querySelectorAll("input[name=availability]")) {
    const room=p.room
    const limit=!room?1:radio.value==="either"?(together?Math.max(room.early,room.late):room.eitherSplit):room[radio.value]
    radio.disabled=quantity>limit
    if (radio.disabled) radio.checked=false
    if (radio.checked) choice=radio.value
  }
  button.disabled=!choice
  const funds=detailBalances.get(plan)
  if(funds){
    const cost=contributionCost(meetupCurrency(p.terms),total,funds)
    plan.querySelector("[data-flexible-funds]").textContent=cost.text
    if(cost.shortage)button.disabled=true
    if(isStableCurrency(p.terms.currency) && (funds.get("lovelace")??0n)<2000000n*BigInt(together?1:quantity)){button.disabled=true;plan.querySelector("[data-flexible-funds]").textContent="Each separate seat deposit needs 2 refundable tADA."}
  }
  button.textContent="Review and Pledge"
  const when=choice==="either"?"either time":choice?"the "+choice+" session":"your selected time"
  const rule=quantity===1?`One seat at ${when}.`:together?
    "All seats stay together.":
    "Seats can fill separate sessions."
  const blocked=!plan.querySelector("input[name=availability]:enabled")
  plan.querySelector(".choice-summary").textContent=blocked?
    "No session has room for that many seats together. Choose fewer seats or allow separate assignments.":
    `${total} ${meetupCurrency(p.terms)}${isStableCurrency(p.terms.currency)?" + "+2*(together?1:quantity)+" refundable tADA":""} · ${rule}`

}

function renderNetwork() {
  $("#network-state").textContent=networkState
  $("#settings").innerHTML=!ledger?"":ledger.policy?
    `<details><summary>Settings policy and Pledge address</summary><p>${esc(ledger.policy)}</p><p>${esc(ledger.flexEscrow??ledger.escrow)}</p></details>`:
    ledger.receipts.some(r=>r.action==="setup")?"<p>Waiting for the Settings output. Check its receipt before trying again.</p>":
    '<p>Hosting starts with a one-time Settings transaction. The signing wallet controls the pilot’s pause key.</p><button class="secondary" data-action="setup">Review Settings launch</button>'
  $("#history").innerHTML=ledger?.receipts.length?ledger.receipts.slice().reverse().map(r=>`<div><b>${esc(r.action)}</b> · ${r.observed?"Output observed "+stamp(r.observed):"Unverified · check before retrying"}
    <a target="_blank" rel="noreferrer" href="https://preprod.cardanoscan.io/transaction/${r.hash}">${r.hash} ↗</a>
    ${r.consumed?`<details><summary>Consumed references</summary>${r.consumed.join("<br>")}</details>`:""}</div>`).join(""):
    ledger?"<p>No submissions.</p>":"<p>Waiting for ledger data.</p>"
  const archives=(ledger?.plans??[]).filter(p=>!p.partySeats)
  if(archives.length) $("#history").insertAdjacentHTML("afterbegin",`<details><summary>Archived pledges</summary>${archives.map(p=>`<div><b>${esc(p.terms.title)}</b> · ${p.feeBps===0?"Original zero-fee pilot":"Earlier 1% pilot"} · <a href="/pledge/invite/${p.hash}">View record</a></div>`).join("")}</details>`)
  if (ledger?.treasury && ledger.feeBps===100) {
    const administration=connected?.bech32===ledger.treasury
    const accounts=Object.entries(ledger.feeAccounts??{fixed:ledger.feeBalance})
    const row=([contract,balance])=>{
      const label={flexible:"Sponsored two-date pledges",meetup:"Single-date Meetups",party:"Earlier pledges · party seats",bundled:"Earlier single-seat pledges",fixed:"Earlier four-seat pledges",sized:"Earlier variable-size pledges"}[contract]
      const collect=balance!==null && Number(balance)>0
      const action=collect?"collectFees":"fundFees"
      return `<p><b>${label}</b> · ${balance===null?"Fee balance unopened":money(balance)+" in fees"}</p>
        ${administration && (collect || (balance===null && ["party","meetup","flexible"].includes(contract)))?`<button class="secondary" data-action="${action}" data-fee-contract="${contract}">${collect?"Review fee collection":"Open fee balance · 2 tADA"}</button>`:""}`
    }
    const current=([name])=>["party","meetup","flexible"].includes(name)
    const controls=accounts.filter(current).map(row).join("")+
      `<details><summary>Archived fee balances</summary>${accounts.filter(a=>!current(a)).map(row).join("")}</details>`
    $("#settings").insertAdjacentHTML("beforeend",`<details><summary>Protocol fee wallet</summary><p>Each successful session pays 1% of its deposits to the Settings wallet.</p><code>${esc(ledger.treasury)}</code>${controls}</details>`)
  }
  const pending=$("#pending-receipt")
  pending.hidden=!waiting
  if (waiting) {
    const link=pending.querySelector("a")
    link.href="https://preprod.cardanoscan.io/transaction/"+waiting
    link.textContent="View transaction "+short(waiting)+" ↗"
  }
  $("#mode span").textContent="Cardano Preprod · Test funds"+(networkState.startsWith("Checking") || ledger?"":" · Ledger unavailable")
}
async function refresh() {
  if (refreshing) return refreshing
  refreshing=(async()=>{
    const before=JSON.stringify(ledger)
    try {
      const config=await call()
      ready=config.ready
      if (!ready) throw Error(config.reason)
      ledger=await call({action:"status"})
      networkState=ledger.sharedUnavailable?"The shared pilot is unavailable. Local pilot recovery is available.":ledger.feeBps===100?"Connected through Demeter.":restartNotice
      if (waiting && ledger.receipts.some(r=>r.hash===waiting && r.observed)) {
        message("Transaction output observed on Preprod · "+short(waiting))
        waiting=null
        try { sessionStorage.removeItem("pledge:pending-tx") } catch {}
      }
    } catch (error) {
      ledger=undefined
      networkState=error.message || "Couldn’t reach the local Preprod server."
    } finally {
      renderNetwork()
      if ($("#create").open) hostPayout()
      updateSpotlight()
      if (!ledger || JSON.stringify(ledger)!==before) render()
    }
  })()
  try { await refreshing } finally { refreshing=undefined }
}

function renderWallet() {
  providers=walletProviders(window.cardano)
  $("#wallet-title").textContent=connected?"Connected wallet":"Connect wallet"
  $("#wallet-guide").hidden=!!connected
  $("#wallet-hint").textContent=connected?"Cardano · Test network":"Choose a Cardano wallet set to Preprod."
  $("#account .account-label").textContent=connected?connected.name:restoring?"Reconnecting…":preferredWallet?"Reconnect Wallet":"Connect Wallet"
  $("#account .account-address").textContent=connected?short(connected.bech32):""
  $("#account").classList.toggle("connected",!!connected)
  if (connected) {
    $("#wallets").innerHTML=`<div class="wallet-account"><b>${esc(connected.name)}</b><code>${esc(connected.bech32)}</code>
      <button class="quiet" data-action="copy">Copy address</button></div><button class="secondary" data-action="disconnect">Disconnect</button>`
    return
  }
  $("#wallets").replaceChildren()
  providers.forEach(({id,name,url,wallet},i)=>{
    const row=document.createElement(wallet?"button":"a")
    row.className="provider"+(wallet?" detected":"")
    if (wallet) {
      row.dataset.provider=i
      row.disabled=connecting
    } else {
      row.href=url
      row.target="_blank"
      row.rel="noopener noreferrer"
    }
    row.innerHTML=`<span class="provider-logo" aria-hidden="true">${esc(name.charAt(0))}</span><span><b>${esc(name)}</b>
      <small>${wallet?"Ready to connect":"Get wallet"}</small></span><span class="provider-action">${wallet?"Connect":"Open ↗"}</span>`
    if (id) row.firstElementChild.replaceChildren($("#wallet-marks").content.querySelector('[data-mark="'+id+'"]').cloneNode(true))
    const injectedIcon=/^data:image\/(png|jpeg|webp|svg\+xml);/i.test(wallet?.icon ?? "") ? wallet.icon : ""
    if (id || injectedIcon) {
      const img=document.createElement("img")
      img.alt=""
      img.addEventListener("error",()=>img.remove(),{once:true})
      img.src=injectedIcon || "wallets/"+id+".png"
      row.firstElementChild.append(img)
    }
    $("#wallets").append(row)
  })
  if (!providers.some(p=>p.wallet)) $("#wallet-hint").textContent="On a phone, open this link in your Cardano wallet’s dApp browser. On a computer, enable your wallet extension. Select Preprod in the wallet."
  if (preferredWallet) {
    const forget=document.createElement("button")
    forget.className="quiet"
    forget.dataset.action="disconnect"
    forget.textContent="Forget saved wallet"
    $("#wallets").append(forget)
  }
}
function walletDialog() {
  $("#wallet .wallet-error").textContent=""
  renderWallet()
  show("wallet")
}
function disconnect() {
  clearTimeout(discoveryTimer)
  connectionAttempt++
  connecting=restoring=false
  connected=review=undefined
  if ($("#review").open) $("#review").close()
  renderConnection()
}
function renderConnection() {
  if ($("#faucet").open) faucet.refresh(true)
  renderWallet()
  render()
  redrawPlan()
  renderNetwork()
  if ($("#create").open) hostPayout()
}
function redrawPlan() {
  const plan=$("#detail[open] .plan")
  if (!plan) return
  const choice=plan.querySelector("[name=availability]:checked")?.value
  const quantity=plan.querySelector("[name=quantity]")?.value
  const together=plan.querySelector("[name=together]")?.checked
  const mode=plan.querySelector("[name=mode]:checked")?.value
  const support=plan.querySelector("[name=support]")?.value
  const p=activities().find(p=>p.hash===plan.dataset.parent)
  if (!p) { $("#detail").close(); return }
  if(isGiveaway(p)){
    if(plan.dataset.head!==[p.stateRef,p.phase,connected?.bech32].join("|"))viewPlan(p)
    return
  }
  viewPlan(p)
  if(isMeetup(p)) {
    const newQuantity=$("#detail [name=quantity]")
    if(newQuantity && quantity && [...newQuantity.options].some(o=>o.value===quantity))newQuantity.value=quantity
    const newMode=[...$("#detail").querySelectorAll("[name=mode]")].find(r=>r.value===mode)
    if(newMode)newMode.checked=true
    const newSupport=$("#detail [name=support]")
    if(newSupport && support)newSupport.value=support
    $("#detail").querySelectorAll("[data-contribution]").forEach(displayContributionFunds)
    return
  }
  const updated=$("#detail .plan")
  if(mode==="sponsor" && updated.querySelector('[name=mode][value=sponsor]')){
    updated.querySelector('[name=mode][value=sponsor]').checked=true
    updated.querySelector("[data-reserve-panel]").hidden=true
    updated.querySelector("[data-contribution]").hidden=false
  }
  if(support && updated.querySelector("[name=support]")){
    updated.querySelector("[name=support]").value=support
    displayContributionFunds(updated.querySelector("[data-contribution]"))
  }
  const count=updated.querySelector("[name=quantity]")
  if (count && quantity) {
    if (![...count.options].some(o=>o.value===quantity)) count.add(new Option(seatLabel(Number(quantity)),quantity))
    count.value=quantity
  }
  const toggle=updated.querySelector("[name=together]")
  if (toggle && together!==undefined) toggle.checked=together
  for (const input of updated.querySelectorAll("[name=availability]")) input.checked=input.value===choice
  updateChoice(updated)
}
async function connect(provider,button) {
  if (connecting || (!button && restoring)) return
  clearTimeout(discoveryTimer)
  const {name,wallet,key}=provider
  const dialog=$("#wallet")
  const attempt=++connectionAttempt
  connecting=!!button
  restoring=!button
  if (button) {
    for (const row of $("#wallets").querySelectorAll("button")) row.disabled=true
    button.querySelector("small").textContent="Connecting…"
    $("#wallet .wallet-error").textContent=""
  } else renderWallet()
  try {
    const result=button?await connectTestWallet(wallet):await restoreTestWallet(wallet,()=>attempt===connectionAttempt)
    if (!result || attempt!==connectionAttempt || (button && !dialog.open)) return
    const {session,addr}=result
    connected={name,session,addr,bech32:cardanoAddressToBech32(addr)}
    if (button) {
      rememberWallet(key)
      dialog.close()
    }
    renderConnection()
    if (button) message(name+" connected.")
  } catch (error) {
    if (button && attempt===connectionAttempt) $("#wallet .wallet-error").textContent=error?.message || error?.info || "Wallet access was declined. You can try again."
  } finally {
    if (attempt===connectionAttempt) {
      connecting=restoring=false
      renderWallet()
    }
  }
}
function restoreWallet(retries=12) {
  clearTimeout(discoveryTimer)
  if (!preferredWallet || connected || connecting || restoring) return
  const provider=walletProviders(window.cardano).find(p=>p.key===preferredWallet && p.wallet)
  if (provider) return connect(provider)
  // Some extensions inject their provider after the document has loaded.
  if (retries>0) discoveryTimer=setTimeout(()=>restoreWallet(retries-1),400)
}
function syncWalletChoice() {
  const latest=readWalletChoice()
  if (latest!==preferredWallet) {
    preferredWallet=latest
    disconnect()
  }
  restoreWallet()
}

function checkCurrentWallet(account) {
  if (connected!==account) throw Error("The wallet connection changed. Review again with the current wallet.")
}
async function verify(account=connected) {
  if (!account) throw Error("Connect a Preprod wallet first.")
  checkCurrentWallet(account)
  try { await verifyAccount(account.session,account.addr) }
  catch (error) { if (connected===account) disconnect(); throw error }
  checkCurrentWallet(account)
  return account
}
function payoutCopy(price,capacity) {
  const {gross,fee,host,withReserve}=sessionPayout(price,capacity)
  return `${capacity} deposits total ${gross} tADA. Pledge earns 1% (${fee.toFixed(2)} tADA). The host earns ${host.toFixed(2)} tADA and receives the full 3 tADA reserve back, for ${withReserve.toFixed(2)} tADA in total. Network fees are separate.`
}
function hostPayout() {
  const hint=$("#create-connection")
  hint.hidden=!ledger || ledger.feeBps===100
  hint.textContent=hint.hidden?"":restartNotice
  const form=$("#create form")
  if(form.elements.kind.value==="meetup"){
    const e=form.elements
    $("#host-payout").textContent="Refundable reserve: 3 tADA · 1% fee on payout."
    $("#fee-estimate").textContent=e.currency.value==="tADA" && ledger?.treasury===connected?.bech32 && ledger?.feeAccounts?.meetup===null?"Settings wallet setup: 2 additional tADA.":""
    return
  }
  $("#host-payout").textContent="Shared refundable reserve: 6 tADA across two dates · 1% fee on payout."
  $("#fee-estimate").textContent=""
}
function create(p) {
  if(isGiveaway(p)){
    if($("#create").open)$("#create").close()
    return detail("Create a community giveaway",giveawayCreateForm(connected,esc))
  }
  const form=$("#create form")
  form.reset()
  if (p) for (const key of ["title","place","category","price"]) form.elements[key].value=p.terms[key]
  const meetup=isMeetup(p)
  form.elements.currency.value=meetupCurrency(p?.terms)
  form.elements.kind.value=meetup?"meetup":"flexible"
  form.elements.capacity.value=p?.terms.capacity??defaultCapacity
  updateMeetupForm(form)
  const replacement=!!p?.hash
  $("#replacement-terms").hidden=!replacement
  const now=Date.now()
  const closes=now+(replacement?15*60000:24*3600000)
  const keepTimes=replacement && p.terms.early>closes && p.terms.late>p.terms.early
  for (const [key,time] of [["closes",closes],["confirmBy",closes+6*3600000],["early",keepTimes?p.terms.early:now+48*3600000],["late",keepTimes?p.terms.late:now+51*3600000]]) {
    const date=new Date(Math.ceil(time/60000)*60000)
    form.elements[key].value=new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
  }
  updateMeetupSchedule(form)
  if ($("#detail").open) $("#detail").close()
  hostPayout()
  show("create")
}
async function prepare(data) {
  const needsFeeRules=["create","join","settle","fundFees","collectFees"].includes(data.action)
  if (!ledger || !ready || (needsFeeRules && ledger.feeBps!==100)) await refresh()
  if (!ledger) throw Error(networkState)
  if (needsFeeRules && ledger.feeBps!==100) throw Error(restartNotice)
  if (data.action==="create" && data.terms.capacity!==defaultCapacity && !ledger.capacityRange)
    throw Error("The coordinator needs the group-size update. Refresh after the server rebuilds.")
  if (!connected) { walletDialog(); return }
  if (data.action!=="setup" && !ledger.policy) { show("network"); return }
  const account=await verify()
  message("Checking wallet inputs on Preprod…")
  const utxos=await account.session.getUtxos()
  checkCurrentWallet(account)
  if(["meetupJoin","join"].includes(data.action) && !utxos?.length){
    const error=Error("This wallet has no available Preprod funds.")
    error.fundingCurrency="tADA"
    throw error
  }
  const plan=activities().find(p=>p.hash===data.parent)
  const action=data.action==="create"?"flexCreate":plan?.sharedReserve?({join:"flexJoin",settle:"flexSettle",refund:"flexRefund"}[data.action]??data.action):data.action
  if((action==="flexCreate" || plan?.sharedReserve) && !ledger.flexEscrow)throw Error("Refresh to load the new two-date contract.")
  const request={...data,action,address:account.addr,utxos}
  let draft
  try { draft=await call(request) }
  catch (error) {
    const api=account.session
    const collateralApi=typeof api.getCollateral==="function"?api:api.experimental
    if (!error.collateralAmount || typeof collateralApi?.getCollateral!=="function") throw error
    checkCurrentWallet(account)
    message("Checking the collateral reserved by your wallet…")
    const collateralUtxos=await collateralApi.getCollateral({amount:error.collateralAmount})
    if (!collateralUtxos?.length) throw error
    await verify(account)
    draft=await call({...request,collateralUtxos})
  }
  checkCurrentWallet(account)
  const selectedCurrency=meetupCurrency(data.boxTerms??data.meetupTerms??data.terms??plan?.terms)
  if(isStableCurrency(selectedCurrency) && draft.settlementAsset!==tokenUnits[selectedCurrency])
    throw Error("This coordinator could not verify the selected Preprod asset. Refresh before reviewing again.")
  review={...draft,parent:data.parent}
  const view=transactionReview({...data,action},plan,review,stamp)
  $("#review-title").textContent=view.title
  $("#summary").innerHTML=renderTransactionReview(review,view,esc)
  show("review")
}
async function sign() {
  const draft=review
  if (!draft) throw Error("Prepare a fresh transaction.")
  const account=await verify()
  message("Waiting for your wallet signature…")
  const witnesses=await account.session.signTx(draft.tx,true)
  await verify(account)
  waiting=draft.hash
  try { sessionStorage.setItem("pledge:pending-tx",waiting) } catch {}
  renderNetwork()
  stopPolling=Date.now()+300000
  review=undefined
  for (const d of document.querySelectorAll("dialog[open]")) d.close()
  message("Submitting via Demeter · "+short(waiting))
  try {
    await call({action:"submit",ticket:draft.ticket,witnesses})
    message("Submitted · Awaiting ledger observation · "+short(waiting))
  } catch (error) {
    if(error.reviewChanged){
      waiting=null
      try { sessionStorage.removeItem("pledge:pending-tx") } catch {}
      await refresh()
      const plan=activities().find(p=>p.hash===draft.parent)
      if(plan) viewPlan(plan)
      message(error.message+" Your wallet was not charged.")
      return
    }
    message((error?.message || "Submission unverified.")+" Check the receipt before trying again.")
  }
  await refresh()
}
async function transaction(fn) {
  if (signing) return
  signing=true
  document.body.setAttribute("aria-busy","true")
  try { await fn() }
  catch (error) { message(error?.message || error?.info || "Wallet request declined or unavailable.") }
  finally { signing=false; document.body.removeAttribute("aria-busy") }
}
function resetFilters() {
  filter="All"
  $(".search input").value=""
  render()
}
function focusView() {
  if (tab()==="protection") return
  if (["#examples","#sailing-example"].includes(location.hash)) {
    if (location.hash==="#sailing-example") selectExample("sailing")
    $("#practice-title").focus({preventScroll:true})
    $("#examples").scrollIntoView({block:"start"})
    return
  }
  $(tab()==="how"?"#landing-title":"#heading").focus({preventScroll:true})
  window.scrollTo(0,0)
}
function start() {
  faucet=setupFaucet({call,account:()=>connected,verify,walletDialog,show})
  $("#faucet").addEventListener("close",refreshContributionFunds)
  $("#detail").addEventListener("input",event=>{
    const form=event.target.closest("[data-contribution]")
    if(form) displayContributionFunds(form)
  })
  const invitePath=location.pathname.match(/^\/pledge\/invite\/([a-f0-9]{64})$/i)
  if (invitePath) history.replaceState(null,"","/pledge/"+(location.hash || "#invite/"+invitePath[1].toLowerCase()))
  initExamples()
  updateSpotlight()
  try {
    const hash=readPledgeItem(sessionStorage,"pending-tx")
    if (hash && /^[0-9a-f]{64}$/.test(hash)) {
      waiting=hash
      stopPolling=Date.now()+300000
      renderNetwork()
    }
  } catch {}
  $("#wallet").addEventListener("close",()=>{
    if (connecting && !$("#wallet").open) { connectionAttempt++; connecting=false; renderWallet() }
  })
  window.addEventListener("storage",event=>{
    if (event.key===walletChoiceKey || event.key===null) syncWalletChoice()
    if (event.key===savedKey || event.key===null) { saved=readBookmarks(); render() }
  })
  window.addEventListener("pageshow",syncWalletChoice)
  window.addEventListener("focus",()=>{
    syncWalletChoice()
    if ($("#wallet").open && !connecting) renderWallet()
    if($("#detail").open && !signing)refreshContributionFunds()
  })
  $("#detail").addEventListener("change",event=>{
    if(event.target.name==="mode" && event.target.closest(".plan")?.querySelector("[data-reserve-panel]")){
      const p=event.target.closest(".plan"),sponsor=event.target.value==="sponsor"
      p.querySelector("[data-reserve-panel]").hidden=sponsor
      p.querySelector("[data-contribution]").hidden=!sponsor
      return
    }
    if (["quantity","together","availability"].includes(event.target.name)) updateChoice(event.target.closest(".plan"))
  })
  const capacityInput=$("#create [name=capacity]")
  capacityInput.min=minCapacity
  capacityInput.max=maxCapacity
  const createForm=$("#create form")
  createForm.addEventListener("input",event=>{
    if(event.target.name==="kind" && event.target.value==="giveaway")return create(giveawayTemplate)
    if(event.target.name==="threshold") createForm.elements.target.value=event.target.value==="attendance"?Math.min(20,Number(capacityInput.value)):200
    updateMeetupForm(createForm,event.target.name==="kind")
    updateMeetupSchedule(createForm)
    hostPayout()
  })
  $("#detail").addEventListener("submit",event=>{
    if(event.target.matches("form[data-box]")){
      event.preventDefault()
      const boxForm=event.target
      return transaction(async()=>prepare(await giveawayRequest(boxForm)))
    }
    const form=event.target.closest("[data-contribution]")
    if(!form) return
    event.preventDefault()
    const sponsor=form.dataset.contribution==="sponsor"
    transaction(async()=>{
      try {
        const parent=form.closest(".plan").dataset.parent
        await prepare({action:activities().find(p=>p.hash===parent)?.sharedReserve?"flexSponsor":"meetupJoin",parent,
          quantity:sponsor?0:Number(form.elements.quantity.value),support:sponsor?Number(form.elements.support.value):undefined})
      } catch(error) {
        if(!error.fundingCurrency || !form.isConnected)throw error
        form.querySelector("[data-funds]").textContent=error.message
      }
    })
  })
  document.addEventListener("click",async event=>{
    const b=event.target.closest("button")
    if (!b || signing) return
    const {action, save, open, filter:category, use, provider}=b.dataset
    if (provider!==undefined) return connect(providers[Number(provider)],b)
    if (save) {
      if (saved.has(save)) saved.delete(save)
      else saved.add(save)
      let feedback=saved.has(save)?"Added to Saved.":"Removed from Saved."
      try { localStorage.setItem(savedKey,JSON.stringify([...saved])) } catch { feedback+=" Browser storage is unavailable on this device." }
      const grid=b.closest(".grid")
      render()
      const next=grid?.querySelector('[data-save="'+save+'"]') ?? grid?.querySelector("[data-save]") ?? $(".catalog-nav [aria-current]")
      next?.focus({preventScroll:true})
      message(feedback)
      return
    }
    if (category) { filter=category; render(); return }
    if (open) return viewPlan(templatesAndPlans().find(p=>p.id===open))
    if (use) return create(templates.find(p=>p.id===use))
    if (action==="guide") return show("pledge-guide")
    if (action==="affordable-seats"){
      const form=b.closest("form")
      form.elements.quantity.value=b.value
      displayContributionFunds(form)
      form.querySelector('[type="submit"]').focus()
      return
    }
    if (action==="faucet"){
      if($("#wallet").open)$("#wallet").close()
      return faucet.open()
    }
    if (action==="claim-funds") return faucet.claim()
    if (action==="retry-invite") return openInvite()
    if (action==="open-share") return openShare(b.dataset.url,$("#detail-title").textContent)
    if (action==="copy-invite" || action==="share-invite") {
      const input=$("#qr-link")
      if (action==="share-invite") {
        const title=$("#qr-title").textContent
        try { await navigator.share({title,text:`Join me for ${title}. See the event details and pledge your support.`,url:input.value}); return }
        catch (error) { if (error.name==="AbortError") return }
      }
      try { await navigator.clipboard.writeText(input.value); message("Invite link copied.") }
      catch { input.focus(); input.select(); message("Copy the selected invite link.") }
      return
    }
    if (action==="reset") return resetFilters()
    if (action==="cancel") { b.closest("dialog").close(); return }
    if (action==="wallet") return walletDialog()
    if (action==="disconnect") { rememberWallet(null); disconnect(); $("#wallet").close(); message("Wallet disconnected."); return }
    if (action==="copy") {
      try { await navigator.clipboard.writeText(connected.bech32); b.textContent="Copied" }
      catch { message("Select and copy the address shown above.") }
      return
    }
    if (action==="create") return create()
    if (action==="network") { renderNetwork(); show("network"); return }
    if (action==="refresh") {
      b.disabled=true
      b.textContent="Refreshing…"
      try { await refresh(); redrawPlan() }
      finally {
        b.disabled=false
        b.textContent=b.classList.contains("refresh-availability")?"Refresh availability":"Refresh ledger"
      }
      return
    }
    if (action==="sign") return transaction(sign)
    if (["setup","settle","join","refund","fundFees","collectFees","meetupCancel","meetupReturn","meetupConfirm","flexClose"].includes(action)) {
      if (!connected) return walletDialog()
      const plan=b.closest(".plan")
      const choice=plan?.querySelector("input[name=availability]:checked")?.value
      const choices=choice==="either"?["early","late"]:choice?[choice]:[]
      if (action==="join" && !choices.length) return message("Choose your availability first.")
      const quantity=Number(plan?.querySelector("[name=quantity]")?.value??1)
      const together=plan?.querySelector("[name=together]")?.checked??true
      return transaction(async()=>{
        try{
          await prepare({action,choices,quantity,together,feeContract:b.dataset.feeContract,parent:plan?.dataset.parent,target:b.dataset.target,targets:b.dataset.targets?.split(","),slot:b.dataset.slot})
        }catch(error){
          if(action!=="join" || !error.fundingCurrency || !plan?.isConnected)throw error
          plan.querySelector("[data-flexible-funds]").textContent=error.message
        }
      })
    }
  })
  $("#create form").onsubmit=event=>{
    event.preventDefault()
    updateMeetupSchedule(event.target)
    if (!event.target.reportValidity()) return
    const terms=Object.fromEntries(new FormData(event.target))
    terms.price=Number(terms.price)
    terms.capacity=Number(terms.capacity)
    for (const k of ["early","late","closes","confirmBy"]) if(k in terms) terms[k]=Date.parse(terms[k])
    if(terms.kind==="meetup"){
      terms.target=Number(terms.target)
      transaction(()=>prepare({action:"meetupCreate",meetupTerms:terms}))
    } else transaction(()=>prepare({action:"create",terms}))
  }
  for (const d of document.querySelectorAll("dialog")) d.addEventListener("cancel",event=>{if (signing) event.preventDefault()})
  $("#review").addEventListener("close",()=>{review=undefined})
  $(".search input").oninput=render
  $(".sort select").onchange=render
  window.addEventListener("hashchange",()=>{
    resetFilters()
    if (isPlanLink(location.hash)) openInvite()
    else {
      if ($("#detail").open) $("#detail").close()
      focusView()
      if (location.hash==="#wallet") walletDialog()
      if (location.hash==="#guide") show("pledge-guide")
      if (location.hash==="#community-giveaway") viewPlan(giveawayTemplate)
      if (location.hash==="#faucet") faucet.open()
    }
  })
  $("#detail").addEventListener("close",()=>{
    if (isPlanLink(location.hash) || location.hash==="#community-giveaway") history.replaceState(null,"",location.pathname+location.search+"#discover")
  })
  for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML=icon(el.dataset.icon)
  syncWalletChoice()
  render()
  if (isPlanLink(location.hash)) openInvite()
  else {
    if (location.hash==="#wallet") walletDialog()
      if (location.hash==="#guide") show("pledge-guide")
      if (location.hash==="#community-giveaway") viewPlan(giveawayTemplate)
      if (location.hash==="#faucet") faucet.open()
    if (["#examples","#sailing-example"].includes(location.hash)) focusView()
    refresh()
  }
  setInterval(()=>{
    if (!document.hidden && !signing && !$("dialog[open]")) refresh()
  },60000)
  setInterval(()=>{
    if (waiting && Date.now()<stopPolling && !signing && !document.hidden && !$("dialog[open]")) refresh()
  },15000)
}
if (typeof document!=="undefined") start()
