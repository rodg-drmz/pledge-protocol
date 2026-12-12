// Preprod fungible tUSDM (CIP-68 label 333). Never match a wallet asset by ticker.
export const tUsdmUnit = "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9" + "0014df10745553444d";
// USDCx on Cardano Preprod. tiUSD is Hyperfluid's Preprod demo asset.
export const tokenUnits = {
  tUSDM: tUsdmUnit,
  tUSDCx: "d8906ca5c7ba124a0407a32dab37b2c82b13b3dcd9111e42940dcea4" + "5553444378",
  tiUSD: "d0e8da5e2bf496457281e83925b573a861d29d08be8a7dd6bc788b7d" + "7469555344",
} as const;
export type StableCurrency = keyof typeof tokenUnits;
export type Currency = "tADA" | StableCurrency;
export function isStableCurrency(value: unknown): value is StableCurrency {
  return typeof value === "string" && Object.hasOwn(tokenUnits, value);
}
export const returnAda = 2_000_000n;
export function meetupCurrency(terms?:{currency?:Currency}) {
  return isStableCurrency(terms?.currency) ? terms.currency : "tADA";
}

export function formatToken(quantity:string) {
  const units=BigInt(quantity);
  const fraction=String(units%1_000_000n).padStart(6,"0").replace(/0+$/,"");
  return String(units/1_000_000n)+(fraction?"."+fraction:"");
}
