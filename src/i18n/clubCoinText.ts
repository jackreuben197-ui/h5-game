/** Apply to translation templates before inserting player names or other parameters. */
export function formatClubCoinText(message: string, coin: string): string {
  return message
    .replace(/联盟币|聯盟幣|联盟幣|聯盟币|(?:Union|Alliance) Coins?|Moedas? da União/gi, coin)
    .replace(/(^|[^a-z_])UC(?:s|\s*[币幣])?(?=$|[^a-z_])/gi, (_match, prefix: string) => prefix + coin)
}
