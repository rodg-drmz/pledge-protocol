import {Cbor,CborUInt} from "@harmoniclabs/cbor"
import {formatToken,tokenUnits,returnAda} from "../src/meetup-currency.ts"

// CIP-30 getBalance returns a CBOR Value. Decode it locally and match the full asset ID.
export function walletFunds(cbor) {
  const value=Cbor.parse(cbor)
  const [coin,assets]=value instanceof CborUInt?[value]:value.array
  const balances=new Map([["lovelace",coin.num]])
  const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("")
  for(const {k:policy,v:names} of assets?.map??[]){
    for(const {k:name,v:quantity} of names.map)balances.set(hex(policy.bytes)+hex(name.bytes),quantity.num)
  }
  return balances
}

export function contributionCost(currency,amount,balances,seatPrice) {
  const token=tokenUnits[currency],unit=token??"lovelace"
  const cost=BigInt(amount)*1000000n
  const parts=[`Pledge ${amount} ${currency}`+(token?" + 2 refundable tADA":"")]
  let shortage,affordableSeats
  if(balances){
    const balance=balances.get(unit)??0n
    parts.push(`Wallet balance ${formatToken(String(balance))} ${currency}`)
    if(seatPrice){
      affordableSeats=Number(balance/(BigInt(seatPrice)*1000000n))
      if(token && affordableSeats*seatPrice<amount && affordableSeats>0){
        parts.push(`Your tokens cover ${affordableSeats} ${affordableSeats===1?"seat":"seats"}`)
      }
    }
    if(balance<cost){
      shortage=currency
      parts.push(`You need ${formatToken(String(cost-balance))} more ${currency}.`)
    }else if(token && (balances.get("lovelace")??0n)<returnAda){
      shortage="tADA"
      parts.push("Add tADA for the refundable deposit and fees.")
    }else{
      parts.push("Fees and available inputs checked at review.")
    }
  }
  return {text:parts.join(" · "),shortage,affordableSeats}
}

export const faucetSupplies=currency=>currency==="tADA" || currency?.startsWith("Demo ")
