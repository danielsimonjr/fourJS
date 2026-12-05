// CPU oracle for the OpenType-generated MSDF text fixture — imports no renderer
// and no engine module. The font is the repo's 9-glyph noto-geometry.ttf subset,
// embedded as base64 so the browser page can rasterize it without a network or a
// file system; the same bytes feed the generator under test and this oracle.
//
// The oracle derives everything from the glyph's OpenType outline commands: it
// flattens Béziers with its own subdivision, computes exact signed distances to
// the resulting segments by nonzero winding, and integrates exact per-pixel
// polygon coverage by scanline. The only input it shares with the generator is
// the outline itself and the fixed subdivision count below — a change to either
// side's flattening shows up as atlas-byte and contour mismatches, not as a
// silent pass.

/** The fixture font, base64-encoded (tests/fixtures/fonts/noto-geometry.ttf). */
export const FONT_BASE64 =
  "AAEAAAASAQAABAAgR0RFRgAUAAUAABncAAAAHEdQT1NEdkx1AAAZ+AAAACBHU1VCkxWCFgAAGhgA" +
  "AAA2T1MvMmjrXjEAAATYAAAAYFNUQVRI7zu8AAAaUAAAAP5jbWFwAK4BzQAABTgAAABUY3Z0ID4M" +
  "GzQAABSsAAABLGZwZ22eNhnaAAAFjAAADhVnYXNwAAAAEAAAGdQAAAAIZ2x5Zr3DKT0AAAEsAAAC" +
  "+GhlYWQj5J4gAAAEWAAAADZoaGVhDLMHkQAABLQAAAAkaG10eBAnAFkAAASQAAAAJGxvY2EDYwQo" +
  "AAAERAAAABRtYXhwAtoQlQAABCQAAAAgbmFtZXglpQcAABXYAAAD3HBvc3T/nwAyAAAZtAAAACBw" +
  "cmVwRH7GuQAAE6QAAAEFAAIADP/yAZgC1AAfACsAMkAvDwEAAQ4BAgACTAACAAMAAgOAAAAAAWEA" +
  "AQFwTQADAwRhAAQEcQROJCMbJSoFDRsrNzQ2Njc+AjU0JiMiBgcnNjYzMhYVFAYGBw4CFRUjBzQ2" +
  "MzIWFRQGIyImjA8lICcrEj47MUwjHyhhPF9oHTUkISMMRhcjGxkkJBkbI+QmNzIbISwqHjA0GRFG" +
  "FRxeUS0/NR4cKikdEZMlHh4lJCAgAAADAGEAAAJUAsoAEAAZACIAREBBBgEFAgFMBwECCAEFBAIF" +
  "ZwADAwBfBgEAAGpNAAQEAV8AAQFrAU4aGhIRAQAaIhohHRsYFhEZEhkPDQAQARAJDRYrATIWFRQG" +
  "BxUeAhUUBiMjERMyNjU0JiMjFRURMzI2NTQmIwEtholGQi1JKoVz+95cRFNbdpBfSk1jAspPYj9T" +
  "DAUHJkY4YWoCyv7QOzo7M+NL/v1KPDhFAAACAD3/9gLQAtUADwAbAB9AHAADAwFhAAEBcE0AAgIA" +
  "YQAAAHEATiQlJiMEDRorARQGBiMiJiY1NDY2MzIWFgUUFjMyNjU0JiMiBgLQS5Jsb5NISJNwa5JL" +
  "/cxyeXpwcHl5cwFmb6VcXKZvbqRcW6Vvh5ubh4eZmQACADf/9gIBAiIAFwAeAENAQAwBAgENAQMC" +
  "AkwABQABAgUBZwcBBAQAYQYBAABzTQACAgNhAAMDcQNOGRgBABwbGB4ZHhEPCggGBQAXARcIDRYr" +
  "ATIWFhUVIRYWMzI2NxUGBiMiJiY1NDY2FyIGByEmJgEkRWM1/pECWVAzTyopUDdMdUE7a0Y/SQcB" +
  "EQE+AiI8bUk1W18TEk0SET57WVh+REhRSERVAAABACgCXgDxAv4ACwAgsQZkREAVBgACAAEBTAAB" +
  "AAGFAAAAdhUUAg0YK7EGAEQTDgIHIzU+Ajcz8QwyORg6DyMiC2oC9BI5ORIMEzQ3Fv//ADf/9gIB" +
  "Av4CJgAFAAAABwAIAi0AAP///rsCXv+EAv4ABwAG/pMAAAABAAAACQEYABgAZgAGAAIAmAD8AI0A" +
  "AAGJDhUABAAEAAAAAAAAAFkAsADsAUABZwFzAXwAAQAAAAICDIu904NfDzz1AAcD6AAAAADdgNPn" +
  "AAAAAN7EhKT9k/57CvAEKwAAAAYAAgAAAAAAAAJYAF4BBAAAAbIADAKKAGEDDQA9AjQANwEZACgC" +
  "NAA3AAD+uwABAAAELf7bAAALGP2T/ZQK8AABAAAAAAAAAAAAAAAAAAAACQAEAkYBkAAFAAACigJY" +
  "AAAASwKKAlgAAAFeADIBQgAAAgsFAgQFBAICBAAAAAMAAAAAAAAAAAAAAABHT09HAEAAIADpBC3+" +
  "2wAABC0BJQAAAAEAAAAAAhgCygAAACAABAAAAAIAAAADAAAAFAADAAEAAAAUAAQAQAAAAAwACAAC" +
  "AAQAIAA/AEIATwDp//8AAAAgAD8AQgBPAOn////h/8P/wf+1/x4AAQAAAAAAAAAAAAAAALAALCCw" +
  "AFVYRVkgIEu4AA5RS7AGU1pYsDQbsChZYGYgilVYsAIlYbkIAAgAY2MjYhshIbAAWbAAQyNEsgAB" +
  "AENgQi2wASywIGBmLbACLCMhIyEtsAMsIGSzAxQVAEJDsBNDIGBgQrECFENCsSUDQ7ACQ1R4ILAM" +
  "I7ACQ0NhZLAEUHiyAgICQ2BCsCFlHCGwAkNDsg4VAUIcILACQyNCshMBE0NgQiOwAFBYZVmyFgEC" +
  "Q2BCLbAELLADK7AVQ1gjISMhsBZDQyOwAFBYZVkbIGQgsMBQsAQmWrIoAQ1DRWNFsAZFWCGwAyVZ" +
  "UltYISMhG4pYILBQUFghsEBZGyCwOFBYIbA4WVkgsQENQ0VjRWFksChQWCGxAQ1DRWNFILAwUFgh" +
  "sDBZGyCwwFBYIGYgiophILAKUFhgGyCwIFBYIbAKYBsgsDZQWCGwNmAbYFlZWRuwAiWwDENjsABS" +
  "WLAAS7AKUFghsAxDG0uwHlBYIbAeS2G4EABjsAxDY7gFAGJZWWRhWbABK1lZI7AAUFhlWVkgZLAW" +
  "QyNCWS2wBSwgRSCwBCVhZCCwB0NQWLAHI0KwCCNCGyEhWbABYC2wBiwjISMhsAMrIGSxB2JCILAI" +
  "I0KwBkVYG7EBDUNFY7EBDUOwCWBFY7AFKiEgsAhDIIogirABK7EwBSWwBCZRWGBQG2FSWVgjWSFZ" +
  "ILBAU1iwASsbIbBAWSOwAFBYZVktsAcssAlDK7IAAgBDYEItsAgssAkjQiMgsAAjQmGwAmJmsAFj" +
  "sAFgsAcqLbAJLCAgRSCwDkNjuAQAYiCwAFBYsEBgWWawAWNgRLABYC2wCiyyCQ4AQ0VCKiGyAAEA" +
  "Q2BCLbALLLAAQyNEsgABAENgQi2wDCwgIEUgsAErI7AAQ7AEJWAgRYojYSBkILAgUFghsAAbsDBQ" +
  "WLAgG7BAWVkjsABQWGVZsAMlI2FERLABYC2wDSwgIEUgsAErI7AAQ7AEJWAgRYojYSBksCRQWLAA" +
  "G7BAWSOwAFBYZVmwAyUjYUREsAFgLbAOLCCwACNCsw0MAANFUFghGyMhWSohLbAPLLECAkWwZGFE" +
  "LbAQLLABYCAgsA9DSrAAUFggsA8jQlmwEENKsABSWCCwECNCWS2wESwgsBBiZrABYyC4BABjiiNh" +
  "sBFDYCCKYCCwESNCIy2wEixLVFixBGREWSSwDWUjeC2wEyxLUVhLU1ixBGREWRshWSSwE2UjeC2w" +
  "FCyxABJDVVixEhJDsAFhQrARK1mwAEOwAiVCsQ8CJUKxEAIlQrABFiMgsAMlUFixAQBDYLAEJUKK" +
  "iiCKI2GwECohI7ABYSCKI2GwECohG7EBAENgsAIlQrACJWGwECohWbAPQ0ewEENHYLACYiCwAFBY" +
  "sEBgWWawAWMgsA5DY7gEAGIgsABQWLBAYFlmsAFjYLEAABMjRLABQ7AAPrIBAQFDYEItsBUsALEA" +
  "AkVUWLASI0IgRbAOI0KwDSOwCWBCILAUI0IgYLABYbcYGAEAEQATAEJCQopgILAUQ2CwFCNCsRQI" +
  "K7CLKxsiWS2wFiyxABUrLbAXLLEBFSstsBgssQIVKy2wGSyxAxUrLbAaLLEEFSstsBsssQUVKy2w" +
  "HCyxBhUrLbAdLLEHFSstsB4ssQgVKy2wHyyxCRUrLbArLCMgsBBiZrABY7AGYEtUWCMgLrABXRsh" +
  "IVktsCwsIyCwEGJmsAFjsBZgS1RYIyAusAFxGyEhWS2wLSwjILAQYmawAWOwJmBLVFgjIC6wAXIb" +
  "ISFZLbAgLACwDyuxAAJFVFiwEiNCIEWwDiNCsA0jsAlgQiBgsAFhtRgYAQARAEJCimCxFAgrsIsr" +
  "GyJZLbAhLLEAICstsCIssQEgKy2wIyyxAiArLbAkLLEDICstsCUssQQgKy2wJiyxBSArLbAnLLEG" +
  "ICstsCgssQcgKy2wKSyxCCArLbAqLLEJICstsC4sIDywAWAtsC8sIGCwGGAgQyOwAWBDsAIlYbAB" +
  "YLAuKiEtsDAssC8rsC8qLbAxLCAgRyAgsA5DY7gEAGIgsABQWLBAYFlmsAFjYCNhOCMgilVYIEcg" +
  "ILAOQ2O4BABiILAAUFiwQGBZZrABY2AjYTgbIVktsDIsALEAAkVUWLEOBkVCsAEWsDEqsQUBFUVY" +
  "MFkbIlktsDMsALAPK7EAAkVUWLEOBkVCsAEWsDEqsQUBFUVYMFkbIlktsDQsIDWwAWAtsDUsALEO" +
  "BkVCsAFFY7gEAGIgsABQWLBAYFlmsAFjsAErsA5DY7gEAGIgsABQWLBAYFlmsAFjsAErsAAWtAAA" +
  "AAAARD4jOLE0ARUqIS2wNiwgPCBHILAOQ2O4BABiILAAUFiwQGBZZrABY2CwAENhOC2wNywuFzwt" +
  "sDgsIDwgRyCwDkNjuAQAYiCwAFBYsEBgWWawAWNgsABDYbABQ2M4LbA5LLECABYlIC4gR7AAI0Kw" +
  "AiVJiopHI0cjYSBYYhshWbABI0KyOAEBFRQqLbA6LLAAFrAXI0KwBCWwBCVHI0cjYbEMAEKwC0Mr" +
  "ZYouIyAgPIo4LbA7LLAAFrAXI0KwBCWwBCUgLkcjRyNhILAGI0KxDABCsAtDKyCwYFBYILBAUViz" +
  "BCAFIBuzBCYFGllCQiMgsApDIIojRyNHI2EjRmCwBkOwAmIgsABQWLBAYFlmsAFjYCCwASsgioph" +
  "ILAEQ2BkI7AFQ2FkUFiwBENhG7AFQ2BZsAMlsAJiILAAUFiwQGBZZrABY2EjICCwBCYjRmE4GyOw" +
  "CkNGsAIlsApDRyNHI2FgILAGQ7ACYiCwAFBYsEBgWWawAWNgIyCwASsjsAZDYLABK7AFJWGwBSWw" +
  "AmIgsABQWLBAYFlmsAFjsAQmYSCwBCVgZCOwAyVgZFBYIRsjIVkjICCwBCYjRmE4WS2wPCywABaw" +
  "FyNCICAgsAUmIC5HI0cjYSM8OC2wPSywABawFyNCILAKI0IgICBGI0ewASsjYTgtsD4ssAAWsBcj" +
  "QrADJbACJUcjRyNhsABUWC4gPCMhG7ACJbACJUcjRyNhILAFJbAEJUcjRyNhsAYlsAUlSbACJWG5" +
  "CAAIAGNjIyBYYhshWWO4BABiILAAUFiwQGBZZrABY2AjLiMgIDyKOCMhWS2wPyywABawFyNCILAK" +
  "QyAuRyNHI2EgYLAgYGawAmIgsABQWLBAYFlmsAFjIyAgPIo4LbBALCMgLkawAiVGsBdDWFAbUllY" +
  "IDxZLrEwARQrLbBBLCMgLkawAiVGsBdDWFIbUFlYIDxZLrEwARQrLbBCLCMgLkawAiVGsBdDWFAb" +
  "UllYIDxZIyAuRrACJUawF0NYUhtQWVggPFkusTABFCstsEMssDorIyAuRrACJUawF0NYUBtSWVgg" +
  "PFkusTABFCstsEQssDsriiAgPLAGI0KKOCMgLkawAiVGsBdDWFAbUllYIDxZLrEwARQrsAZDLrAw" +
  "Ky2wRSywABawBCWwBCYgICBGI0dhsAwjQi5HI0cjYbALQysjIDwgLiM4sTABFCstsEYssQoEJUKw" +
  "ABawBCWwBCUgLkcjRyNhILAGI0KxDABCsAtDKyCwYFBYILBAUVizBCAFIBuzBCYFGllCQiMgR7AG" +
  "Q7ACYiCwAFBYsEBgWWawAWNgILABKyCKimEgsARDYGQjsAVDYWRQWLAEQ2EbsAVDYFmwAyWwAmIg" +
  "sABQWLBAYFlmsAFjYbACJUZhOCMgPCM4GyEgIEYjR7ABKyNhOCFZsTABFCstsEcssQA6Ky6xMAEU" +
  "Ky2wSCyxADsrISMgIDywBiNCIzixMAEUK7AGQy6wMCstsEkssAAVIEewACNCsgABARUUEy6wNiot" +
  "sEossAAVIEewACNCsgABARUUEy6wNiotsEsssQABFBOwNyotsEwssDkqLbBNLLAAFkUjIC4gRooj" +
  "YTixMAEUKy2wTiywCiNCsE0rLbBPLLIAAEYrLbBQLLIAAUYrLbBRLLIBAEYrLbBSLLIBAUYrLbBT" +
  "LLIAAEcrLbBULLIAAUcrLbBVLLIBAEcrLbBWLLIBAUcrLbBXLLMAAABDKy2wWCyzAAEAQystsFks" +
  "swEAAEMrLbBaLLMBAQBDKy2wWyyzAAABQystsFwsswABAUMrLbBdLLMBAAFDKy2wXiyzAQEBQyst" +
  "sF8ssgAARSstsGAssgABRSstsGEssgEARSstsGIssgEBRSstsGMssgAASCstsGQssgABSCstsGUs" +
  "sgEASCstsGYssgEBSCstsGcsswAAAEQrLbBoLLMAAQBEKy2waSyzAQAARCstsGosswEBAEQrLbBr" +
  "LLMAAAFEKy2wbCyzAAEBRCstsG0sswEAAUQrLbBuLLMBAQFEKy2wbyyxADwrLrEwARQrLbBwLLEA" +
  "PCuwQCstsHEssQA8K7BBKy2wciywABaxADwrsEIrLbBzLLEBPCuwQCstsHQssQE8K7BBKy2wdSyw" +
  "ABaxATwrsEIrLbB2LLEAPSsusTABFCstsHcssQA9K7BAKy2weCyxAD0rsEErLbB5LLEAPSuwQist" +
  "sHossQE9K7BAKy2weyyxAT0rsEErLbB8LLEBPSuwQistsH0ssQA+Ky6xMAEUKy2wfiyxAD4rsEAr" +
  "LbB/LLEAPiuwQSstsIAssQA+K7BCKy2wgSyxAT4rsEArLbCCLLEBPiuwQSstsIMssQE+K7BCKy2w" +
  "hCyxAD8rLrEwARQrLbCFLLEAPyuwQCstsIYssQA/K7BBKy2whyyxAD8rsEIrLbCILLEBPyuwQCst" +
  "sIkssQE/K7BBKy2wiiyxAT8rsEIrLbCLLLILAANFUFiwBhuyBAIDRVgjIRshWVlCK7AIZbADJFB4" +
  "sQUBFUVYMFktAAAAAEu4AMhSWLEBAY5ZsAG5CAAIAGNwsQAHQkALk4NzAF1RQQAtCQAqsQAHQkAU" +
  "iAh4CGgIYgJWBkYIOgYyBCQHCQoqsQAHQkAUkAaABnAGZQBcBE4GQAQ2AisFCQoqsQAQQkELIkAe" +
  "QBpAGMAVwBHADsAMwAlAAAkACyqxABlCQQsAQABAAEAAQABAAEAAQABAAEAACQALKrkAAwAARLEk" +
  "AYhRWLBAiFi5AAMAZESxKAGIUVi4CACIWLkAAwAARFkbsScBiFFYugiAAAEEQIhjVFi5AAMAAERZ" +
  "WVlZWUAUigZ6BmoGZAFYBEgGPAQ0AiYFCQ4quAH/hbAEjbECAESzBWQGAEREAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
  "AAAAWwBbAEkASQLKAAACGAAA/xAC1P/2AiL/9v8QAFwAXABLAEsCPAAAAkX/+ABcAFwASwBLAjwC" +
  "PAAAAAACRQJF//gAAABbAFsASQBJAsr/9gL4Ahj/9v8QAtX/9gL9AiL/9v8QAEgASAA+AD4BaADo" +
  "/6D/EAFoAOj/mv8QAEgASAA+AD4BHwEfAFsAWwBJAEkCygAAAuwCGAAA/xAC1f/2AuwCIv/2/xAA" +
  "OwA7ACwALAEq/34BYQDi/6D/EAEy/3YBYQDo/5r/EAA7ADsALAAsAssBoALgAmEBHwCPAuABmALg" +
  "AmcBGQCPAAAAGgE+AAMAAQQJAAAAaAAAAAMAAQQJAAEAEgBoAAMAAQQJAAIADgB6AAMAAQQJAAMA" +
  "NgCIAAMAAQQJAAQAIgC+AAMAAQQJAAUArADgAAMAAQQJAAYAIAGMAAMAAQQJAQQADgB6AAMAAQQJ" +
  "AQUADAGsAAMAAQQJAQYACAG4AAMAAQQJAQcAFAHAAAMAAQQJAQgACgHUAAMAAQQJAQkADgB6AAMA" +
  "AQQJAQoADAHeAAMAAQQJAQsAEAHqAAMAAQQJAQwACAH6AAMAAQQJAQ0AEgICAAMAAQQJAQ4ACgIU" +
  "AAMAAQQJAQ8ACgIeAAMAAQQJARAAEgIoAAMAAQQJAREAEgIoAAMAAQQJARIAGgI6AAMAAQQJARMA" +
  "DAJUAAMAAQQJARQAKAJgAAMAAQQJARUACAKIAAMAAQQJARYADgKQAEMAbwBwAHkAcgBpAGcAaAB0" +
  "ACAAMgAwADEANQAtADIAMAAyADEAIABHAG8AbwBnAGwAZQAgAEwATABDAC4AIABBAGwAbAAgAFIA" +
  "aQBnAGgAdABzACAAUgBlAHMAZQByAHYAZQBkAC4ATgBvAHQAbwAgAFMAYQBuAHMAUgBlAGcAdQBs" +
  "AGEAcgAyAC4AMAAwADgAOwBHAE8ATwBHADsATgBvAHQAbwBTAGEAbgBzAC0AUgBlAGcAdQBsAGEA" +
  "cgBOAG8AdABvACAAUwBhAG4AcwAgAFIAZQBnAHUAbABhAHIAVgBlAHIAcwBpAG8AbgAgADIALgAw" +
  "ADAAOAA7ACAAdAB0AGYAYQB1AHQAbwBoAGkAbgB0ACAAKAB2ADEALgA4ACkAIAAtAGwAIAA4ACAA" +
  "LQByACAANQAwACAALQBHACAAMgAwADAAIAAtAHgAIAAxADQAIAAtAEQAIABsAGEAdABuACAALQBm" +
  "ACAAbgBvAG4AZQAgAC0AYQAgAHEAcwBxACAALQBYACAAIgAiAE4AbwB0AG8AUwBhAG4AcwAtAFIA" +
  "ZQBnAHUAbABhAHIAVwBlAGkAZwBoAHQAVABoAGkAbgBFAHgAdAByAGEATABpAGcAaAB0AEwAaQBn" +
  "AGgAdABNAGUAZABpAHUAbQBTAGUAbQBpAEIAbwBsAGQAQgBvAGwAZABFAHgAdAByAGEAQgBvAGwA" +
  "ZABCAGwAYQBjAGsAVwBpAGQAdABoAEMAbwBuAGQAZQBuAHMAZQBkAFMAZQBtAGkAQwBvAG4AZABl" +
  "AG4AcwBlAGQATgBvAHIAbQBhAGwAQwBvAG4AdAByAGEAcwB0ACAAKABHAHIAbwB0AGUAcwBxAHUA" +
  "ZQApAFQAZQB4AHQARABpAHMAcABsAGEAeQADAAAAAAAA/5wAMgAAAAAAAAAAAAAAAAAAAAAAAAAA" +
  "AAEAAf//AA8AAQAAAAwAAAAAAAAAAQADAAUAAQABAAAAAAABAAEAAAAKABwAHgABREZMVAAIAAQA" +
  "AAAA//8AAAAAAAAAAQAAAAoAMgA0AARERkxUABpjeXJsACRncmVrACRsYXRuACQABAAAAAD//wAA" +
  "AAAAAAAAAAAAAAABAAEACAADAAAAFAAPAAAALAEEd2dodAEFAAB3ZHRoAQ8AAUNUR1IBFAACAB4A" +
  "KgA2AEIATgBaAGYAcgB+AIoAlgCiAK4AugDGAAEAAAAAAQYAZAAAAAEAAAAAAQcAyAAAAAEAAAAA" +
  "AQgBLAAAAAEAAAACAQkBkAAAAAEAAAAAAQoB9AAAAAEAAAAAAQsCWAAAAAEAAAAAAQwCvAAAAAEA" +
  "AAAAAQ0DIAAAAAEAAAAAAQ4DhAAAAAEAAQAAARAAPoAAAAEAAQAAAREASwAAAAEAAQAAARIAV4AA" +
  "AAEAAQACARMAZAAAAAEAAgACARUAAAAAAAEAAgAAARYAZAAAAAA=";

/** The fixture glyph: a TrueType letter whose stem joints are right angles. */
export const GLYPH_CHARACTER = "B";
/** Atlas texels per em the page rasterizes the font at. */
export const PIXELS_PER_EM = 64;
/** The atlas distance range the page encodes with, in texels. */
export const MSDF_RANGE = 2;
/**
 * Line segments the browser oracle flattens into — finer than the generator's
 * density-scaled count so a flattening defect cannot cancel out of the GPU
 * gate (the package test uses 512 for the same reason).
 */
export const CURVE_SUBDIVISIONS = 512;

/** Decodes the embedded base64 font into bytes the generator and parser take. */
export function decodeFontBytes() {
  const binary = atob(FONT_BASE64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The middle of three values — the combine the shader compiles. */
export function medianOfThree(a, b, c) {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return Math.max(low, Math.min(high, c));
}

/**
 * Distance a decoded atlas texel carries through the median combine, in atlas
 * texels: each encoded channel stores distance / (2 · range) + 0.5.
 */
export function medianDistance(channels, range) {
  return (
    (medianOfThree(channels[0], channels[1], channels[2]) - 0.5) * 2 * range
  );
}

/** The same decode through a mean combine — the implementation the gate excludes. */
export function meanDistance(channels, range) {
  return ((channels[0] + channels[1] + channels[2]) / 3 - 0.5) * 2 * range;
}

/** Screen coverage the material reconstructs from a decoded distance. */
export function coverageFromDistance(distance) {
  return Math.max(0, Math.min(1, 0.5 + distance));
}

/**
 * Flattens OpenType path commands to contours of texel points. Quadratics and
 * cubics subdivide into CURVE_SUBDIVISIONS equal segments each; contours close
 * implicitly from their last point back to their first. Y is up (§7a): font
 * units scale by scale, then the baseline sits baseline texels above the floor.
 */
export function flattenCommands(commands, scale, baseline) {
  const contours = [];
  let current = [];
  let x = 0;
  let y = 0;
  const push = (px, py) => {
    x = px;
    y = py;
    current.push({ x: px, y: py });
  };
  const flush = () => {
    if (current.length > 1) contours.push(current);
    current = [];
  };
  for (const command of commands) {
    if (command.type === "M") {
      flush();
      push(command.x * scale, command.y * scale + baseline);
    } else if (command.type === "L") {
      push(command.x * scale, command.y * scale + baseline);
    } else if (command.type === "Q") {
      const x0 = x;
      const y0 = y;
      const cx = command.x1 * scale;
      const cy = command.y1 * scale + baseline;
      const ex = command.x * scale;
      const ey = command.y * scale + baseline;
      for (let step = 1; step <= CURVE_SUBDIVISIONS; step++) {
        const t = step / CURVE_SUBDIVISIONS;
        const u = 1 - t;
        push(
          u * u * x0 + 2 * u * t * cx + t * t * ex,
          u * u * y0 + 2 * u * t * cy + t * t * ey,
        );
      }
    } else if (command.type === "C") {
      const x0 = x;
      const y0 = y;
      const c1x = command.x1 * scale;
      const c1y = command.y1 * scale + baseline;
      const c2x = command.x2 * scale;
      const c2y = command.y2 * scale + baseline;
      const ex = command.x * scale;
      const ey = command.y * scale + baseline;
      for (let step = 1; step <= CURVE_SUBDIVISIONS; step++) {
        const t = step / CURVE_SUBDIVISIONS;
        const u = 1 - t;
        push(
          u * u * u * x0 +
            3 * u * u * t * c1x +
            3 * u * t * t * c2x +
            t * t * t * ex,
          u * u * u * y0 +
            3 * u * u * t * c1y +
            3 * u * t * t * c2y +
            t * t * t * ey,
        );
      }
    } else {
      flush();
    }
  }
  flush();
  return contours;
}

/** Unsigned distance from a point to one segment. */
export function segmentDistance(px, py, segment) {
  const dx = segment.bx - segment.ax;
  const dy = segment.by - segment.ay;
  const span = dx * dx + dy * dy;
  const along =
    span === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((px - segment.ax) * dx + (py - segment.ay) * dy) / span),
        );
  return Math.hypot(
    px - (segment.ax + along * dx),
    py - (segment.ay + along * dy),
  );
}

/** Closes each flattened contour into the segments distance and coverage use. */
export function contourSegments(contours) {
  const segments = [];
  for (const contour of contours) {
    for (let index = 0; index < contour.length; index++) {
      const a = contour[index];
      const b = contour[(index + 1) % contour.length];
      segments.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
    }
  }
  return segments;
}

/** Whether a point sits inside the closed contours, by nonzero winding. */
export function pointIsInside(px, py, segments) {
  let winding = 0;
  for (const segment of segments) {
    if (segment.ay <= py ? segment.by <= py : segment.by > py) continue;
    const cross =
      (segment.bx - segment.ax) * (py - segment.ay) -
      (segment.by - segment.ay) * (px - segment.ax);
    if (py < segment.by && cross > 0) winding += 1;
    else if (py >= segment.by && cross < 0) winding -= 1;
  }
  return winding !== 0;
}

/** Exact signed distance from a cell-space point to the flattened outline. */
export function trueDistance(px, py, segments) {
  let boundary = Infinity;
  for (const segment of segments) {
    boundary = Math.min(boundary, segmentDistance(px, py, segment));
  }
  return pointIsInside(px, py, segments) ? boundary : -boundary;
}

const ORACLE_GRID_CELL = 4;

/**
 * Indexes flattened segments for fast signed-distance and coverage queries.
 * Every segment is inserted into the grid cells its AABB covers (clamped onto
 * the cell so outlines that stick out of the glyph box still live on the
 * border). Winding uses a per-scanline bucket. The boundary distance expands
 * Chebyshev rings from the query's nearest grid cell and stops when every
 * unvisited cell is at least as far as the nearest hit — there is no final
 * brute pass over unseen segments.
 */
export function createOutlineOracle(segments, width, height) {
  const cols = Math.max(1, Math.ceil(width / ORACLE_GRID_CELL));
  const rows = Math.max(1, Math.ceil(height / ORACLE_GRID_CELL));
  const grid = Array.from({ length: rows * cols }, () => []);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    minX = Math.min(minX, segment.ax, segment.bx);
    minY = Math.min(minY, segment.ay, segment.by);
    maxX = Math.max(maxX, segment.ax, segment.bx);
    maxY = Math.max(maxY, segment.ay, segment.by);
    const left = Math.max(
      0,
      Math.min(
        cols - 1,
        Math.floor(Math.min(segment.ax, segment.bx) / ORACLE_GRID_CELL),
      ),
    );
    const right = Math.max(
      0,
      Math.min(
        cols - 1,
        Math.floor(Math.max(segment.ax, segment.bx) / ORACLE_GRID_CELL),
      ),
    );
    const top = Math.max(
      0,
      Math.min(
        rows - 1,
        Math.floor(Math.min(segment.ay, segment.by) / ORACLE_GRID_CELL),
      ),
    );
    const bottom = Math.max(
      0,
      Math.min(
        rows - 1,
        Math.floor(Math.max(segment.ay, segment.by) / ORACLE_GRID_CELL),
      ),
    );
    for (let gy = top; gy <= bottom; gy++) {
      for (let gx = left; gx <= right; gx++) {
        grid[gy * cols + gx].push(index);
      }
    }
  }

  const activeAtY = Array.from({ length: height + 2 }, () => []);
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    const low = Math.floor(Math.min(segment.ay, segment.by));
    const high = Math.floor(Math.max(segment.ay, segment.by));
    for (let y = Math.max(0, low); y <= Math.min(height + 1, high); y++) {
      activeAtY[y].push(index);
    }
  }

  const seenAt = new Int32Array(segments.length);
  let stamp = 1;
  const nextStamp = () => {
    stamp += 1;
    if (stamp === 0x7fffffff) {
      seenAt.fill(0);
      stamp = 1;
    }
    return stamp;
  };

  const insideAt = (px, py) => {
    if (py < 0 || py > height) return pointIsInside(px, py, segments);
    const y0 = Math.max(0, Math.min(height, Math.floor(py)));
    const mark = nextStamp();
    let winding = 0;
    for (const yi of [y0, y0 + 1]) {
      if (yi >= activeAtY.length) continue;
      for (const index of activeAtY[yi]) {
        if (seenAt[index] === mark) continue;
        seenAt[index] = mark;
        const segment = segments[index];
        if (segment.ay <= py ? segment.by <= py : segment.by > py) continue;
        const cross =
          (segment.bx - segment.ax) * (py - segment.ay) -
          (segment.by - segment.ay) * (px - segment.ax);
        if (py < segment.by && cross > 0) winding += 1;
        else if (py >= segment.by && cross < 0) winding -= 1;
      }
    }
    return winding !== 0;
  };

  const cellDistance = (px, py, gx, gy) => {
    const left = gx * ORACLE_GRID_CELL;
    const right = left + ORACLE_GRID_CELL;
    const bottom = gy * ORACLE_GRID_CELL;
    const top = bottom + ORACLE_GRID_CELL;
    const dx = px < left ? left - px : px > right ? px - right : 0;
    const dy = py < bottom ? bottom - py : py > top ? py - top : 0;
    return Math.hypot(dx, dy);
  };

  const minOutsideRing = (px, py, cx, cy, ring) => {
    let minOutside = Infinity;
    const next = ring + 1;
    for (let dy = -next; dy <= next; dy++) {
      for (let dx = -next; dx <= next; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== next) continue;
        const gx = cx + dx;
        const gy = cy + dy;
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
        minOutside = Math.min(minOutside, cellDistance(px, py, gx, gy));
      }
    }
    return minOutside;
  };

  const stats = {
    distanceQueries: 0,
    distanceSegmentVisits: 0,
    bruteQueries: 0,
  };

  const boundaryDistance = (px, py) => {
    const cx = Math.max(
      0,
      Math.min(cols - 1, Math.floor(px / ORACLE_GRID_CELL)),
    );
    const cy = Math.max(
      0,
      Math.min(rows - 1, Math.floor(py / ORACLE_GRID_CELL)),
    );
    let ring = 0;
    let best = Infinity;
    const mark = nextStamp();
    const maxRing = Math.max(cols, rows);
    while (ring <= maxRing) {
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const gx = cx + dx;
          const gy = cy + dy;
          if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
          for (const index of grid[gy * cols + gx]) {
            if (seenAt[index] === mark) continue;
            seenAt[index] = mark;
            stats.distanceSegmentVisits += 1;
            best = Math.min(best, segmentDistance(px, py, segments[index]));
          }
        }
      }
      const outside = minOutsideRing(px, py, cx, cy, ring);
      if (best < Infinity && outside >= best) {
        break;
      }
      ring += 1;
    }
    return best;
  };

  return {
    bounds: { minX, minY, maxX, maxY },
    stats,
    /** Signed distance in cell texel space — same result as `trueDistance`. */
    signedDistance(px, py) {
      stats.distanceQueries += 1;
      const boundary = boundaryDistance(px, py);
      return insideAt(px, py) ? boundary : -boundary;
    },
    /** Exact coverage of a cell-space axis-aligned square. */
    coverage(x0, y0, x1, y1) {
      if (x1 < minX || x0 > maxX || y1 < minY || y0 > maxY) return 0;
      const yLow = Math.max(0, Math.floor(y0));
      const yHigh = Math.min(height + 1, Math.ceil(y1));
      const mark = nextStamp();
      const subset = [];
      for (let y = yLow; y <= yHigh; y++) {
        if (y >= activeAtY.length) continue;
        for (const index of activeAtY[y]) {
          if (seenAt[index] === mark) continue;
          seenAt[index] = mark;
          subset.push(segments[index]);
        }
      }
      if (subset.length === 0) return 0;
      return outlineCoverageFast(x0, y0, x1, y1, subset);
    },
  };
}

/**
 * The outline's sharpest interior vertex whose one-texel bisector sentinels
 * stay clear of the contour and inside the cell — the corner the rendered
 * comparison pins. Returns null when no vertex qualifies, so the check can
 * say so instead of asserting a fabricated corner.
 */
export function sharpestCorner(
  contours,
  segments,
  cellWidth,
  cellHeight,
  margin,
) {
  let best = null;
  const evaluate = (vertex, incoming, outgoing) => {
    const d1 = Math.hypot(incoming.x, incoming.y);
    const d2 = Math.hypot(outgoing.x, outgoing.y);
    if (d1 < 1e-9 || d2 < 1e-9) return;
    const u = { x: incoming.x / d1, y: incoming.y / d1 };
    const v = { x: outgoing.x / d2, y: outgoing.y / d2 };
    const n1 = { x: -u.y, y: u.x };
    const n2 = { x: -v.y, y: v.x };
    const bis = { x: n1.x + n2.x, y: n1.y + n2.y };
    const length = Math.hypot(bis.x, bis.y);
    if (length < 1e-6) return; // a straight continuation is no corner
    let direction = { x: bis.x / length, y: bis.y / length };
    // The left-of-edge normals point into the interior only for one winding;
    // flip the bisector when this contour is wound the other way.
    if (
      trueDistance(
        vertex.x + direction.x * 0.5,
        vertex.y + direction.y * 0.5,
        segments,
      ) < 0
    ) {
      direction = { x: -direction.x, y: -direction.y };
    }
    // The bisector's edge clearance per texel stepped along it — the rate at
    // which the distance to each adjacent edge grows, signed away by abs()
    // because the flip above only fixed the direction, not the normals.
    const clearance = Math.min(
      Math.abs(n1.x * direction.x + n1.y * direction.y),
      Math.abs(n2.x * direction.x + n2.y * direction.y),
    );
    if (clearance < 1e-6) return;
    const step = margin / clearance;
    const inner = {
      x: vertex.x + direction.x * step,
      y: vertex.y + direction.y * step,
    };
    const outer = {
      x: vertex.x - direction.x * step,
      y: vertex.y - direction.y * step,
    };
    const inside =
      inner.x > 1 &&
      inner.y > 1 &&
      inner.x < cellWidth - 1 &&
      inner.y < cellHeight - 1 &&
      Math.abs(trueDistance(inner.x, inner.y, segments)) >= margin - 0.05 &&
      Math.abs(trueDistance(outer.x, outer.y, segments)) >= margin - 0.05 &&
      outer.x > 1 &&
      outer.y > 1 &&
      outer.x < cellWidth - 1 &&
      outer.y < cellHeight - 1;
    if (!inside) return;
    const sharpness = Math.abs(u.x * v.x + u.y * v.y); // 0 = perpendicular
    // Tie equally sharp vertices by closeness to the cell's centre, so the
    // pinned corner stays inside a small rendered frame at every row scale.
    const centreDistance = Math.hypot(
      vertex.x - cellWidth / 2,
      vertex.y - cellHeight / 2,
    );
    const better =
      !best ||
      sharpness < best.sharpness - 1e-9 ||
      (Math.abs(sharpness - best.sharpness) <= 1e-9 &&
        centreDistance < best.centreDistance - 1e-9);
    if (better) {
      best = {
        vertex,
        inner,
        outer,
        sharpness,
        centreDistance,
        direction,
        step,
      };
    }
  };
  for (const contour of contours) {
    const count = contour.length;
    for (let index = 0; index < count; index++) {
      const previous = contour[(index - 1 + count) % count];
      const vertex = contour[index];
      const next = contour[(index + 1) % count];
      evaluate(
        vertex,
        { x: vertex.x - previous.x, y: vertex.y - previous.y },
        { x: next.x - vertex.x, y: next.y - vertex.y },
      );
    }
  }
  return best;
}

/**
 * Exact fraction of the cell-space square [x0, x1] × [y0, y1] the outline
 * covers, by scanline integration: the band is cut at every vertex height, so
 * each sub-band keeps a fixed crossing set whose x positions are linear in y
 * and every covered span integrates as a trapezoid — no sampling.
 */
/** Same scanline integral as {@link outlineCoverage}, fewer per-query allocations. */
function outlineCoverageFast(x0, y0, x1, y1, segments) {
  const levels = [y0, y1];
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const ay = segment.ay;
    const by = segment.by;
    if (ay > y0 && ay < y1) levels.push(ay);
    if (by > y0 && by < y1) levels.push(by);
  }
  levels.sort(compareNumbers);
  let area = 0;
  const xs = [];
  const dir = [];
  const sax = [];
  const say = [];
  const sbx = [];
  const sby = [];
  const order = [];
  for (let level = 0; level + 1 < levels.length; level++) {
    const bottom = levels[level];
    const top = levels[level + 1];
    if (top === bottom) continue;
    const middle = (top + bottom) / 2;
    xs.length = 0;
    dir.length = 0;
    sax.length = 0;
    say.length = 0;
    sbx.length = 0;
    sby.length = 0;
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      const ay = segment.ay;
      const by = segment.by;
      if ((ay <= bottom && by <= bottom) || (ay >= top && by >= top)) continue;
      if (ay === by) continue;
      xs.push(
        segment.ax + ((middle - ay) * (segment.bx - segment.ax)) / (by - ay),
      );
      dir.push(by > ay ? 1 : -1);
      sax.push(segment.ax);
      say.push(ay);
      sbx.push(segment.bx);
      sby.push(by);
    }
    const count = xs.length;
    if (count < 2) continue;
    order.length = count;
    for (let i = 0; i < count; i++) order[i] = i;
    order.sort((a, b) => xs[a] - xs[b]);
    let winding = 0;
    let open = -1;
    for (let k = 0; k < count; k++) {
      const i = order[k];
      const before = winding !== 0;
      winding += dir[i];
      const after = winding !== 0;
      if (after && !before) open = i;
      else if (before && !after) {
        const at = (height, index) =>
          sax[index] +
          ((height - say[index]) * (sbx[index] - sax[index])) /
            (sby[index] - say[index]);
        const widthAt = (height) => {
          const left = Math.max(x0, Math.min(x1, at(height, open)));
          const right = Math.max(x0, Math.min(x1, at(height, i)));
          return Math.max(0, right - left);
        };
        area += ((widthAt(bottom) + widthAt(top)) / 2) * (top - bottom);
      }
    }
  }
  return area;
}

function compareNumbers(a, b) {
  return a - b;
}

export function outlineCoverage(x0, y0, x1, y1, segments) {
  const levels = [y0, y1];
  for (const segment of segments) {
    for (const height of [segment.ay, segment.by]) {
      if (height > y0 && height < y1) levels.push(height);
    }
  }
  levels.sort((a, b) => a - b);
  let area = 0;
  for (let level = 0; level + 1 < levels.length; level++) {
    const bottom = levels[level];
    const top = levels[level + 1];
    if (top === bottom) continue;
    const middle = (top + bottom) / 2;
    const crossings = [];
    for (const segment of segments) {
      const ay = segment.ay;
      const by = segment.by;
      if ((ay <= bottom && by <= bottom) || (ay >= top && by >= top)) continue;
      if (ay === by) continue;
      const at = (height) =>
        segment.ax + ((height - ay) * (segment.bx - segment.ax)) / (by - ay);
      crossings.push({ x: at(middle), direction: by > ay ? 1 : -1, at });
    }
    if (crossings.length < 2) continue;
    crossings.sort((a, b) => a.x - b.x);
    const spans = [];
    let winding = 0;
    let open = null;
    for (const crossing of crossings) {
      const before = winding !== 0;
      winding += crossing.direction;
      const after = winding !== 0;
      if (after && !before) open = crossing;
      else if (before && !after) spans.push([open, crossing]);
    }
    for (const [first, last] of spans) {
      const widthAt = (height) => {
        const left = Math.max(x0, Math.min(x1, first.at(height)));
        const right = Math.max(x0, Math.min(x1, last.at(height)));
        return Math.max(0, right - left);
      };
      // The span's clipped width is linear in y across the sub-band, so the
      // trapezoid rule is exact.
      area += ((widthAt(bottom) + widthAt(top)) / 2) * (top - bottom);
    }
  }
  return area;
}

/**
 * The outline's longest axis-aligned straight segment — along it the rendered
 * ramp is exactly linear, so the rendered bytes can be pinned byte for byte
 * without modeling the derivative quad. Returns null when the outline has no
 * axis-aligned segment.
 */
export function longestAxisAlignedSegment(segments) {
  let best = null;
  for (const segment of segments) {
    const vertical = segment.ax === segment.bx;
    const horizontal = segment.ay === segment.by;
    if (!vertical && !horizontal) continue;
    const length = vertical
      ? Math.abs(segment.by - segment.ay)
      : Math.abs(segment.bx - segment.ax);
    if (!best || length > best.length) {
      best = { ...segment, length, vertical };
    }
  }
  return best;
}
