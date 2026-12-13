export const activityImages:Record<string,string>={
  Sports:"pickleball",Outdoors:"sunset-sailing",Art:"pottery",Music:"music",Food:"pasta",Learning:"coding",Networking:"coding",giveaway:"community-giveaway",
};

export function activityImagePath(terms:{category:string;kind?:string}) {
  const key=terms.kind==="giveaway"?"giveaway":terms.category;
  return "/pledge/images/"+activityImages[key]+".webp";
}
