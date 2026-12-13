import {Cbor,CborUInt} from "@harmoniclabs/cbor"
import {formatToken,tokenUnits,returnAda} from "../src/meetup-currency.ts"

const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")

function addValue(balances, value) {
  const [coin, assets] = value instanceof CborUInt ? [value] : value.array
  const add = (unit, amount) => balances.set(unit, (balances.get(unit) ?? 0n) + amount)
  add("lovelace", coin.num)
  for (const {k: policy, v: names} of assets?.map ?? []) {
    for (const {k: name, v: quantity} of names.map) add(hex(policy.bytes) + hex(name.bytes), quantity.num)
  }
}

export async function availableFunds(session) {
  // A wallet can reserve collateral and omit it from the inputs it offers for payment.
  if (session.getUtxos) {
    try {
      const balances = new Map()
      for (const cbor of await session.getUtxos() ?? []) {
        const [, output] = Cbor.parse(cbor).array
        if (output.array) {
          if (output.array.length === 2) addValue(balances, output.array[1])
        } else {
          const fields = new Map(output.map.map(({k, v}) => [k.num, v]))
          if (!fields.has(2n) && !fields.has(3n)) addValue(balances, fields.get(1n))
        }
      }
      return balances
    } catch { /* A wallet may expose only the aggregate balance until review. */ }
  }
  const balances = new Map()
  addValue(balances, Cbor.parse(await session.getBalance()))
  return balances
}

export function contributionCost(currency,amount,balances,seatPrice) {
  const token=tokenUnits[currency],unit=token??"lovelace"
  const cost=BigInt(amount)*1000000n
  const parts=[`Pledge ${amount} ${currency}`+(token?" + 2 refundable tADA":"")]
  let shortage,affordableSeats
  if(balances){
    const balance=balances.get(unit)??0n
    parts.push(`Available in wallet ${formatToken(String(balance))} ${currency}`)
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
