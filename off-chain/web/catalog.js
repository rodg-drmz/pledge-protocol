import {isMeetup} from "./meetups.js"

export const testerMeetup="c50b533c186e9c8df366cfb06695a3cd1996a127354cd285911be4116665d9e2"
export const hopnonymousMeetup="4ee4feb496e999d6a8de43404fc349f11589bd536b8ce305d57ec67e127ff9ac"
const northPark="de6a076cd7ff8ce9826875cfb6e413e9c184f4110217ade1d5c1a5cb58b4cf27"

export function acceptsContribution(p,now=Date.now()) {
  if(p.template || !p.terms || !(p.terms.closes>now)) return false
  if(p.terms.kind==="giveaway")return p.phase==="open" && p.entries.length<32
  if(isMeetup(p)) return p.phase==="open" && (p.seats<p.terms.capacity || p.sponsors<10)
  return !!p.partySeats && p.feeBps===100 && !p.expired && (p.sponsorshipOpen || p.slots.some(s=>s.joinable))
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
  return exampleIds.map(id=>meetups.find(p=>p.hash===id)).filter(p=>{
    if (!p) return false
    if (p.phase==="returnable") return !!p.stateRef && p.entries.length>0
    return ["confirmed","cancelled","returned"].includes(p.phase) && /^[0-9a-f]{64}$/.test(p.receipt??"")
  })
}

// Guests can finish their part before the other session closes.
export function walletCollectionGroup(p,wallet) {
  const key=wallet?.addr.slice(2,58)
  if (!key || p.template) return
  const host=p.hostKey===key || p.venue===wallet.bech32
  if(p.terms?.kind==="giveaway"){
    if(!host && ![p.buyerKey,p.reviewerKey].includes(key) && !p.entries.some(e=>e.address===wallet.bech32))return
    return ["paid","returned","cancelled"].includes(p.phase)?"past":p.phase==="returnable"?"recovery":"active"
  }
  if (isMeetup(p)) {
    if (!host && !p.entries.some(e=>e.address===wallet.bech32)) return
    if (["confirmed","cancelled","returned"].includes(p.phase)) return "past"
    return p.phase==="returnable"?"recovery":"active"
  }
  if(p.sponsors?.some(e=>e.address===wallet.bech32))return p.expired?"recovery":"active"
  const deposit=p.seats.some(s=>s.owner===key)
  const pending=deposit || (host && p.slots.some(s=>s.open))
  if (pending) return p.expired?"recovery":"active"
  if (host || p.sponsorHistory?.some(e=>e.address===wallet.bech32) || p.pastSeats?.some(s=>s.owner===key)) return "past"
}
