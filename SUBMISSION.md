# Cardano DevX submission

Pledge Protocol is a solo DRMZ entry by Rodrigo Gomez in payments and escrow. The public app runs on Cardano Preprod. [App](https://pledge-preprod-production.up.railway.app/pledge/) · [Repository](https://github.com/rodg-drmz/pledge-protocol) · [Official rules](https://alwaystrue.io/terms-hackathon)

## Try the entry

| What to inspect | Where to start |
| --- | --- |
| One seat deposit can back either of two dates and can be spent once | [Wallet-free Sunset Sailing exercise](https://pledge-preprod-production.up.railway.app/pledge/#sailing-example) |
| A completed stablecoin payout, a host cancellation, and an expired deposit recovery | [Public Preprod receipts](README.md#check-the-drmz-preprod-pilot) |
| Two trading-card boxes competing for the same flexible support | [Published DRMZ Community Giveaway](https://pledge-preprod-production.up.railway.app/pledge/invite/f9813770557d0b18200d20edce3a19ee188f253392e1257e9c0ec435e00c5902) · [Launch transaction](https://preprod.cardanoscan.io/transaction/f9813770557d0b18200d20edce3a19ee188f253392e1257e9c0ec435e00c5902) |
| Wallet signatures, fees, refunds and the trust placed in the organizer and receipt reviewer | [How payouts work](README.md#host-a-pledge) · [Protocol specification](spec/pledge.md) |

The giveaway has a confirmed launch on public Preprod. Automated signed-transaction tests cover reimbursement, cancellation, underfunding, expiry and the 32-contribution limit. The buyer shares purchase evidence privately with a separate reviewer. The contract checks signatures and payout amounts. For the sponsored two-date format, an independent public guest sponsorship followed by a first-session payout is a remaining demonstration milestone.

## Technical checks

- GitHub reports that the public repository was created December 10, 2026 at 14:43 UTC. The root commit contains the generated Aiken, MeshJS, Yaci and ContractsLibrary Settings scaffold. [Root commit](https://github.com/rodg-drmz/pledge-protocol/commit/c4ea0193893820bc4622a52c2fae5345117f5132)
- The README identifies the team, the supported formats, the public contracts and marker policies, and the steps to reproduce the app. With a Demeter Ogmios v6 Preprod key in the local environment, the launch command is `./pledge web`. [Local setup](README.md#run-locally) · [Environment example](.env.example)
- The verification workflow runs `just build` and `just test` in a clean checkout with the Yaci devnet required. Use the run for the SHA entered in the final form. [Verification workflow](https://github.com/rodg-drmz/pledge-protocol/actions/workflows/verify.yml?query=branch%3Amain)
- Individual Luma registration and the solo kickoff submission were previously confirmed by the participant. Eligibility, contact details and form receipts stay with the participant.

## Final handoff

Submit the public repository URL, the full tested Git commit SHA and the Railway URL through the official final form before **Sunday, December 13, 2026 at 10:00 a.m. Pacific (18:00 UTC)**. The form also asks for personal developer-tool feedback. Use the deadline in the official rules. Save the submission receipt privately. [Final form](https://docs.google.com/forms/d/e/1FAIpQLScbpZwX06FYik69ok_DODGKyIpzinC1sX8ifBPry3sJS5uJBQ/viewform) · [Event and schedule](https://alwaystrue.io/hackathon)

The business phase follows on December 14–15. If selected, present the profitability pitch on the recorded call. Otherwise upload the pitch PDF by **Tuesday, December 15 at 10:00 a.m. Pacific (18:00 UTC)**. The code revision entered in the form is the one judged. [Official rules](https://alwaystrue.io/terms-hackathon)
