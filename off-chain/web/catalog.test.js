import {describe,it,expect} from "vitest"
import {acceptsContribution,featuredOrder,preprodOutcomes} from "./catalog.js"

const terms={kind:"meetup",capacity:30,target:20,currency:"Demo tUSDM",closes:200}
const meetup={terms,phase:"open",seats:30,sponsors:9}
describe("Open for pledges",()=>{
  it("keeps an open sponsorship after seats fill, and removes a closed or fully subscribed event",()=>{
    expect(acceptsContribution(meetup,100)).toBe(true)
    expect(acceptsContribution({...meetup,sponsors:10},100)).toBe(false)
    for(const phase of ["unavailable","confirmed","cancelled","returnable","returned","confirmable"])
      expect(acceptsContribution({...meetup,phase},100)).toBe(false)
    expect(acceptsContribution(meetup,200)).toBe(false)
    expect(acceptsContribution({...meetup,template:true},100)).toBe(false)
  })
  it("requires a joinable session under the active flexible-date rules",()=>{
    const plan={terms:{closes:200},slots:[{joinable:true}],partySeats:true,feeBps:100}
    expect(acceptsContribution(plan,100)).toBe(true)
    expect(acceptsContribution({...plan,slots:[]},100)).toBe(false)
    expect(acceptsContribution({...plan,partySeats:false},100)).toBe(false)
    expect(acceptsContribution({...plan,expired:true},100)).toBe(false)
  })
  it("features the signed 10 tADA successor from the same host when open",()=>{
    const [hash]=featuredOrder([])
    const p={hash,venue:"host",terms:{title:"DRMZ Meetup",price:25,closes:Date.now()+60000},partySeats:true,slots:[{joinable:true}],feeBps:100}
    const next={...p,hash:"next",terms:{...p.terms,price:10}}
    expect(featuredOrder([p,next])[0]).toBe("next")
    expect(featuredOrder([p,{...next,venue:"other"}])[0]).toBe(hash)
  })
})
describe("Preprod outcomes",()=>{
  it("replaces an awaiting-refunds example only when a closing receipt is observed",()=>{
    const state={...meetup,hash:"305c9eae6e8a800d7716025f69ba36349da0d32d64218212960e0f1f107f1d29",
      terms:{...terms,currency:"tUSDM"},phase:"returnable",seats:2,gross:10000000,entries:[{}],stateRef:"output#0"}
    expect(preprodOutcomes([state])[0]).toMatchObject({title:"Awaiting refunds",pledge:state.hash,progress:"2 of 20 seats pledged"})
    expect(preprodOutcomes([{...state,phase:"unavailable"}])).toEqual([])
    expect(preprodOutcomes([{...state,phase:"returned"}])).toEqual([])
    expect(preprodOutcomes([{...state,phase:"returned",receipt:"a".repeat(64)}])[0]).toMatchObject({title:"Refunded",action:"View refund"})
  })
})
