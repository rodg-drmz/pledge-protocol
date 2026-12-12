import {meetupCurrency,formatToken} from "../src/meetup-currency.ts"
import {isMeetup} from "./meetups.js"

const testerMeetup="c50b533c186e9c8df366cfb06695a3cd1996a127354cd285911be4116665d9e2"
const northPark="de6a076cd7ff8ce9826875cfb6e413e9c184f4110217ade1d5c1a5cb58b4cf27"

export function acceptsContribution(p,now=Date.now()) {
  if(p.template || !p.terms || !(p.terms.closes>now)) return false
  if(isMeetup(p)) return p.phase==="open" && (p.seats<p.terms.capacity || p.sponsors<10)
  return !!p.partySeats && p.feeBps===100 && !p.expired && p.slots.some(s=>s.joinable)
}

// Prefer the host's starter-pack-priced successor when it is published.
export function featuredOrder(plans) {
  const original=plans.find(p=>p.hash===northPark)
  const replacement=original && plans.find(p=>!isMeetup(p) && p.venue===original.venue &&
    p.terms.title===original.terms.title && p.terms.price===10 && acceptsContribution(p))
  return [replacement?.hash??northPark,testerMeetup]
}

const exampleIds=[
  "115a731240281f39acb3cff24786369b0b964bb24d17555f198cd5c6b7873d08",
  "b5d8f9ae45772ae7dc117ead5e5c9da5e0899062a117993cf6d980e65d728224",
  "305c9eae6e8a800d7716025f69ba36349da0d32d64218212960e0f1f107f1d29",
]
export function preprodOutcomes(meetups) {
  return exampleIds.flatMap(id=>{
    const p=meetups.find(m=>m.hash===id)
    if(!p) return []
    const currency=meetupCurrency(p.terms), amount=formatToken(String(p.gross))+" "+currency
    const progress=p.seats+" of "+p.terms.target+" seats pledged"
    if(p.phase==="returnable" && p.stateRef && p.entries.length)
      return [{title:"Awaiting refunds",progress,body:amount+" is still in escrow. Anyone with a funded Preprod wallet can submit the refunds.",pledge:id}]
    if(!/^[0-9a-f]{64}$/.test(p.receipt??"")) return []
    const ada=p.entries.length*2
    if(p.phase==="confirmed"){
      const fee=Math.floor(p.gross/100)
      const display=n=>(n/1e6).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:6})
      return [{title:"Paid to host",progress,body:"Of the "+amount+" pledged, the host received "+display(p.gross-fee)+" and Pledge received "+display(fee)+".",receipt:p.receipt,action:"View payout"}]
    }
    if(p.phase==="cancelled" || p.phase==="returned")
      return [{title:p.phase==="cancelled"?"Cancelled · Refund sent":"Refunded",progress,body:(p.entries.length===1?"The guest received ":"Guests received ")+amount+" and "+ada+" tADA back in one transaction.",receipt:p.receipt,action:"View refund"}]
    return []
  })
}
