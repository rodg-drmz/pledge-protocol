// Read-only operator command for the shared Preprod dispenser.
const origin=new URL(process.argv[2] || "https://pledge-preprod-production.up.railway.app").origin
const response=await fetch(origin+"/pledge/chain",{method:"POST",
  headers:{origin,"content-type":"application/json"},body:JSON.stringify({action:"faucetStatus"}),signal:AbortSignal.timeout(45000)})
if(!response.ok) throw Error("Faucet status returned HTTP "+response.status)
const status=await response.json()
console.log("Preprod dispenser\n"+status.address)
if(!status.known) throw Error("Unable to verify inventory on Preprod.")
console.log("Balance: "+(Number(status.balances.tADA)/1e6)+" tADA")
console.log(status.available.pack?"Ready for a starter pack.":"Starter pack unavailable. See the operator notes in README.md.")
if(status.canMint) console.log("Refill with Preprod tADA. This dispenser mints all three demo tokens on claim.")
