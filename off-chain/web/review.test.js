import {describe,it,expect} from "vitest"
import {transactionReview,renderTransactionReview} from "./review.js"
import {meetupDetails,meetupProgress} from "./meetups.js"
import {availableFunds,contributionCost} from "./contribution-funds.js"
import {tokenUnits} from "../src/meetup-currency.ts"

const terms={title:"Pottery Workshop",price:12,closes:500,early:1000,late:2000}
const draft={summary:"Original terms",fee:"202357",collateral:"0",outputs:[],hash:"a".repeat(64)}
const stamp=t=>t===500?"Sunday":"Monday"
describe("Guest transaction review",()=>{
  it("reads wallet funds by policy and shows the shortfall for two additional seats",async()=>{
    const unit=tokenUnits["Demo tUSDM"]
    // CIP-30 Value containing 12 tADA and 10 Pledge demo tUSDM.
    const value="821a00b71b00a1581c"+unit.slice(0,56)+"a14c"+unit.slice(56)+"1a00989680"
    const balances=await availableFunds({getBalance:async()=>value})
    expect(contributionCost("Demo tUSDM",20,balances,10)).toMatchObject({affordableSeats:1,shortage:"Demo tUSDM"})
    expect(contributionCost("Demo tUSDM",10,balances,10).shortage).toBeUndefined()
    expect(contributionCost("tUSDM",10,balances,10)).toMatchObject({affordableSeats:0,shortage:"tUSDM"})
    const session={getBalance:async()=>value,getUtxos:async()=>["828082401a004c4b40","8280a2004001"+value]}
    expect((await availableFunds(session)).get("lovelace")).toBe(17000000n)
    session.getUtxos=async()=>["8280a2004001"+value]
    expect((await availableFunds(session)).get("lovelace")).toBe(12000000n)
    expect((await availableFunds({getUtxos:async()=>[]})).size).toBe(0)
  })
  it("shows one flexible deposit, a separate fee and verification details below the main facts",()=>{
    const view=transactionReview({action:"join",choices:["early","late"],quantity:1},{terms},draft,stamp)
    expect(view.total).toEqual(["You lock now","12 tADA"])
    expect(view.rows).toContainEqual(["Session","Either time"])
    expect(view.rows).toContainEqual(["Pledge fee on payout","1% from pledged funds"])
    expect(view.rows).toContainEqual(["Network fee","0.202357 tADA"])
    expect(view.rows.join()).not.toContain("Collateral")
    const html=renderTransactionReview(draft,view,String)
    expect(html.indexOf(draft.hash)).toBeGreaterThan(html.indexOf("<details"))
    expect(html.indexOf(draft.hash)).toBeLessThan(html.indexOf("</details>"))
    expect(html.indexOf("Summary</h3>")).toBeGreaterThan(html.indexOf("</details>"))
  })
  it("counts the ADA return once for the entire token contribution, including sponsorships",()=>{
    const t={...terms,price:10,currency:"Demo tUSDM"}
    for(const [quantity,support,amount] of [[4,undefined,40],[0,5,5]]){
      const view=transactionReview({action:"meetupJoin",quantity,support},{terms:t},{...draft,collateral:"300000"},stamp)
      expect(view.total[1]).toBe(amount+" Demo tUSDM + 2 tADA")
      expect(view.rows).toContainEqual(["Collateral if the script fails","0.3 tADA"])
    }
  })
  it("keeps one pledge action for seats and sponsorship and supports a full Meetup",()=>{
    const event={venue:"addr_test1host",hostKey:"host",terms:{...terms,target:2,capacity:4,threshold:"attendance"},phase:"open",seats:1,sponsors:0,entries:[],gross:10000000}
    const render=p=>meetupDetails(p,undefined,{esc:String,stamp,inviteControls:()=>"<button>Share invite</button>"})
    const html=render(event)
    expect(html.match(/Review and Pledge/g)).toHaveLength(1)
    expect(html).toContain('value="sponsor"')
    expect(html).not.toMatch(/Get test funds|View Meetup launch|Meetup contract/)
    const full=render({...event,seats:4})
    expect(full).toContain('data-contribution="sponsor"')
    expect(full).not.toContain('name="quantity"')
    expect(render({...event,sponsors:10})).not.toContain('name="support"')
    const closed=render({...event,phase:"cancelled",receipt:"b".repeat(64)})
    expect(closed).toContain("View refund receipt")
    expect(closed).not.toContain('data-contribution')
  })
  it("distinguishes minimum attendance from remaining places and handles funding goals and closure",()=>{
    const p={terms:{...terms,target:4,threshold:"attendance",capacity:30,currency:"Demo tUSDM"},gross:40000000,seats:4,qualifies:true,phase:"open"}
    const html=meetupProgress(p)
    for(const label of ["4 seats pledged","Minimum met","4 seats minimum","Capacity 30 seats","26 seats available"])expect(html).toContain(label)
    expect(meetupProgress({...p,phase:"confirmed"})).not.toContain("26 seats available")
    expect(meetupProgress({...p,terms:{...p.terms,threshold:"funding",target:100},qualifies:false})).toContain("60 Demo tUSDM to reach goal")
  })
})
