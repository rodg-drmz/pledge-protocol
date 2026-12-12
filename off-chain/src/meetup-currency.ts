// Preprod fungible tUSDM (CIP-68 label 333). Never match a wallet asset by ticker.
export const tUsdmUnit = "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9" + "0014df10745553444d";
// The public dispenser's native signature policy. Names are hex for "Pledge tUSDM", etc.
export const demoPolicyId = "74155fa49945e1d645c0165f251f78810b801ebaea1e8f63068386e4";
export const demoAssetNames = {
  "Demo tUSDM": "506c6564676520745553444d",
  "Demo tUSDCx": "506c6564676520745553444378",
  "Demo tiUSD": "506c65646765207469555344",
} as const;
const demoUnits = {
  "Demo tUSDM": demoPolicyId + demoAssetNames["Demo tUSDM"],
  "Demo tUSDCx": demoPolicyId + demoAssetNames["Demo tUSDCx"],
  "Demo tiUSD": demoPolicyId + demoAssetNames["Demo tiUSD"],
};
export const tokenUnits = {
  ...demoUnits,
  tUSDM: tUsdmUnit,
  tUSDCx: "d8906ca5c7ba124a0407a32dab37b2c82b13b3dcd9111e42940dcea4" + "5553444378",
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
