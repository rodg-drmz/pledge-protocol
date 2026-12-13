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
  const total=amount+" "+currency+(token?" + 2 refundable tADA":"")
  if(!balances)return {total,text:""}
  const balance=balances.get(unit)??0n
  const affordableSeats=seatPrice?Number(balance/(BigInt(seatPrice)*1000000n)):undefined
  const available=formatToken(String(balance))+" "+currency+" available"
  if(balance<cost)return {total,text:available+" · "+formatToken(String(cost-balance))+" more needed"+(token?"":" before fees"),shortage:currency,affordableSeats}
  if(token && (balances.get("lovelace")??0n)<returnAda)return {total,text:"More tADA needed for the refundable deposit and fees.",shortage:"tADA",affordableSeats}
  return {total,text:available,affordableSeats}
}
