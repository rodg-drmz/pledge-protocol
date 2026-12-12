import {describe,it,expect} from "vitest"
import {transactionReview,renderTransactionReview} from "./review.js"
import {meetupProgress} from "./meetups.js"

const terms={title:"Pottery Workshop",price:12,closes:500,early:1000,late:2000}
const draft={summary:"Original terms",fee:"202357",collateral:"0",outputs:[],hash:"a".repeat(64)}
const stamp=t=>t===500?"Sunday":"Monday"
describe("Guest transaction review",()=>{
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
  it("distinguishes minimum attendance from remaining places and handles funding goals and closure",()=>{
    const p={terms:{...terms,target:4,threshold:"attendance",capacity:30,currency:"Demo tUSDM"},gross:40000000,seats:4,qualifies:true,phase:"open"}
    const html=meetupProgress(p)
    for(const label of ["4 seats pledged","Minimum met","4 seats minimum","Capacity 30 seats","26 seats available"])expect(html).toContain(label)
    expect(meetupProgress({...p,phase:"confirmed"})).not.toContain("26 seats available")
    expect(meetupProgress({...p,terms:{...p.terms,threshold:"funding",target:100},qualifies:false})).toContain("60 Demo tUSDM to reach goal")
  })
})
