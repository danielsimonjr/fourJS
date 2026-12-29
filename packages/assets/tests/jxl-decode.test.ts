import { createHash } from "node:crypto";
import { jxlCodestream } from "../src/jxl-container.js";
// Synthetic bitstreams from hdrify assets/jxl at 1c26f195, MIT, copyright (c) 2025 Ben Houston.
// Expected dimensions and SHA-256 of bottom-up little-endian RGBA16F from hdrify 2.2.0.
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";

import {
  decodeFrame,
  decodeJxl,
  orient,
  sampleConverter,
} from "../src/jxl-decode.js";
import { createJxlLoader } from "../src/jxl.js";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import { readImageHeader } from "../src/jxl-image-header.js";
import { toLinearSrgb, xybFromLinear } from "../src/jxl-color.js";
import { jxlMatrix } from "../src/jxl-matrix.js";
import { JxlBitWriter } from "./jxl-bit-writer.js";
const samples: Record<string, string> = {
  lossy_modular_gray:
    "/wrLQVJcCAiAAADYCgAwAFAAUJoLwAMqQGqkugGGJLDAMAKGd2Qw7UGezdnn3oLnckG5iFxWaWChXorHDU64zgY9d4GOOAuN3cmgMUbGZTTinPO4grgH7jiDM4I53AWxA0aIS4qG9U9xJEqULAmXJmm8JEkiESggEolKQmBmXUCrMAQqnugFCIsIMUY2Sti8zHzMgAI0T1C/UQCwXLlCJUoVMmXYwHmjZlEdO4kkEQIuTx5Nn2Xbchv1ylVDQ2++mAED5ySOX8NDhw2ZivOR8+W+yA+8IV6UyaTqvaY/R7TKuIJvYc0UyY9EwyAmyBUIjJBLJa2oxweQYcc+MJt3PwZy1gmuquUVC1lURRJw5vnnSORNnJCQPkahdFLIJnvlZL87HiBKkqMr4qjdwxj2TfLwACF5B6dBUmT9lv8K6cH9jwr6n+xHJxKZt47qTV3X/1FICFctFrE3yJw8kJBnZc0y3CK2kiFHi2K0lUgdRy8PQ9NdKekcSjHHgBnPhBls7zN2RpfIaprwkxvNL0UYSzjlsAr+45c474b58BUUIRFI14ySMZUrUrWYXHs1f3QNOdbeaXja5bVhmOm0jszSTNSIOQuBX1G0dtb05vfDDQiMaiHcjMKXUGF4y06AASAGReZZgIgdymjKHQ5IYEB83f4XN0mJu8RPWzzeKNx8DPFhlNR+H0x1hndd2nGHhk2eg5RoWrOAsao5SrrXMBVNYckzEGVAhxgaiTsoBSw1YobAv7mcGmXyIU+R/vnKvksJrbdb6q9+SdSXH5cDv6IJGZ1cMBScWgFPnFSyN3N1El+t5k+IbGwn8miUbpaZe2tXLl5ElZ01yVGQ2UItiug6cXNfRhXks1t6j9DyWIP3l8NGS1iTEDAyPI4j5c30PAfhFPT50dLhbxDCIQhogYEABAFTbiQg6OxTAIFfBIFy9KAdmAM=",
  vardct_resampling:
    "/wrLQUJxIUAUiAYAuALhZxUAgAqVUcYNXs71fPmhw2LaxnWGttq2sISx2V4YJCScIBsiRsTub/58McIP8D2PP1qWe3ff3z0QgCH2SSOBJUIeLMUU0lBva3VznC0mxogAdQtA3VZIgTtsSmReZsZMpap3GMCbqjqQ5UXG8IEVeluUls/vU32hQxz4NykIF1xdbmoZF+lzbvq9/kJJi8ZPHBtA/g5Xis52HihN4c6bm9b79/1fj/vvgDkAtAA=",
  vardct_progressive:
    "/wrLQUJxIQooGAFACQAcAwAAAAAAAAAAMABQAFBKKLEpw7fSAT2QnjgaQBPSiKMZhj6gAQYcSqWqnBuJ0FAM9oEYxjDCDnAA0CCVJ4ApBACCANra3tLI0z8TBwsfLSMWf0Zst5dvBY3ZnxE7DP8El3b67HtmEfq7wJkU1vF4a49aHZoPQspCVH0tLFla7YcysCl2DGeqfr0wa7MQxctPjWZG7HtJfivb04S3bNA5k/HhsoIL6MljKOWDoHpni4egnkBZ6aYD4CFpO1diw3cRHAawCgN59eW5g7MvQQQB4MOkYIQoQAkArIAMFMEprMJWtZ8gAAAVKqOMG7yc6/nyQ4fFtI3rDG21bWFJIpQCKZAC242RUYrRjhIjAZ4hxEkAQG/E7vFByrafoulGLsYbPRE1zHLGrsAEy0pg0HS/1e5e9zXib59n7454C1gGDwAShiSdCCmQCMCtdLrUMSUljzFmHgAkjCknTkIKZMGuyMy7vIsxXszJOAcACaXGWJi11jaEFEiDLd3d5WTOzOXkxBgHe38SDiN/cfcRw4qWeMT+RIQJrbpgpKvdXaU+Yd/cjS9mH43bQrGmOtA900w5adJEoZ5dw/tlf0NfDzvW6vYevFMcBErzgXqh/Mkdft5lHdjzufhhY0u4c/u3KLJ48UO/CamxMuGW+4HZvR4S8fwuTveUWmGu0OTs3SYQGcnw+XCzkJIscG4YaiHpJUZDUFJDO5a8GARp0UWQxzeogivhX0qL9jFZ+DDGMAEAFgSZTNLc3EEWJvaqfx+Iuj6j27oPEt3yJOoZ04Z7dZ043svyASWo8DFo3Bu0BA1MIOa/xIADIVvCFMbR77RDhkHK+2DEx/9JeDsrGIpogdJvRGjht4dLp2z5tzRkXIKGRegIeAj/qnoE+Zo/RoNS7I6qbBDBca0KBVq6Bob8PJ2P/z/UnP/fYfDeFmK69XEOIeIGWruLaxaVTs3H1zvFcbIrjjwZzjb6vwcA1sYPoGDmzlr4+xi7rjXHA47kARfru3SC4FcOwRdFuw5txQfvXA9P4zJw4q7G1LGsrQbbNLUmr2vu5nf6a8AXMZaVWeQN5VpAAtDIkcQpLgR7hEJHOVGnmgX37XpzEtUJwyz8IzKp6l6rVXjfXWkRb+InU7VNO8Hfh4TupisZr+3TT4Enx268em0ECrxMOoxHTvtD9/VUIcHFYwwjwUjAoI7/EreAethM8cH/qEdJGDAIgwhoTCpCxP6jyVU4YzUW/zx4QLLzup8EpD1QOJt+C3k+wiX4DF/GGTCh6hfTgcDQdQf9fyI1ub+IFD2iXQ/ReI9/pR8xjo8nOQOl0xwbSAUW8uwAECsKaQSRMOblrfABENWIxU9G8dD4+OJuujhOvxPRxm34lei7eponskO6Bu7Au026JgwNqhz+8XDK1KsuJGccu5kR5qu4GpwB88AYVq9xRQmsfw==",
  vardct_jpeg420:
    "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",
  vardct_noise:
    "/wrLQUJxIRAwgSgA0A0ACDAAAQYckMACtZ8gAAAVKqOMG7yc6/nyQ4fFtI3rDG21bWEJY7O9MEiYAGgBozDFBQYAu3fXDFYLAByiMcIeicM77INgUHEAALAZBMjO8APABPNgweHHDCXyPfwRBMDZH5CAWIMObz5DZubfPOfnDRxIz5zjkNfpfWCX2Ntkl+ECzOZaLD3PkRMYtxB4Lv1k5dwuhO8TRRCHUPmgrIscNX5w4jHqAe0qUCe2VYbhEjHIHAYAgxkJaZQLAfXtYeDh0QwQBNAzUOksAHkXl+VTeQ3FlkiP6xVDhjRaeT6D+LhAoBZ/48BdHL9EXGFRO+O5rp0xWzOh17VJ5OoaTL0PABJKjbFtgKo6EFKwUmFLJMm7uxzeZWb+/MfXgwJB34WfYaNjNx1YELRSPV1OtAVfJsA/7sEfgK0NbQG1CcbORZ8avighMwb4586tEnzyyddys9DiezOHG+fUD7S2uzMsjYKnXbqoQQ9OQo/d3oLBT845L3yfX7Tbt/NvoO9dMn93btjtNQEDPJZl+6BhLbrMxyRSYQb7/rajOijUSP6SvkNClAbK/VICD/sHEDky9BkIKzb0UUaqoUzRK9RsbUav/Xz+CxEGMLCYg6g5DaRJCPDSahgaV5zHvxfx4Flaxb52GrIA6i8HzlohGG4gFlZZvrMjb5pOGDdvU6CWKBiw+X3azXFrupotx5Frul92r6t7w5XiC9N/+IM2KZ+mEH3oQJJLRj+d+37Vmia9xS5qoWyuoI8Oln4MQ3BTlYFYLMJFVPBi0Fe/406RqlgC3J+EDEIkomyN0GlrIgQFrOVzOAjBuRgSNbT8OJa8DlfleyNLqs58aF8t1vCTHb4+sLoHyJ+iA69MTqLcIJE0iRsDXQtDxDcnB4O0UCCLEahqEPkpFDY128CEFwgOBYD3C0P8a7Y/hvgIqESSbwOj/wT0xaIsjajkbiw44x8ZC0j4fVxNJMRGfapxDApKIfD+saRC9i2r/9u7RcKzB7FPAFbVpB8tqoEZ/VF06HCU7VD1LBKQ+AHFJpsnSq+Iz+NQ/DaQf4MXS+tiKSSQIPqAlFARHU4xWj0uRr6AlVP2uBG19LWaOG1yRLnvwahNrPgiLebhy2TnTw/B0KUdJnCNP1Ukjb+rzr0LXBFJ+f3XaiX53BTwrVmeDUn2HBfDIkL5ZMoFNCVFBg==",
  vardct_odd_multigroup:
    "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",
  "features/extra_channels":
    "AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAAJanhsbAoAAACfanhsY/8KCECLHEE5Ci1GjnKujK1sjC7tzQ0UrQQIAAABANwBSxiLFUJ6UM8BAMCetUdGAACAvQAABA4AAFAApKsAAABrrtoCAADwAQCAOgAAQAFA5wAAAKxSEwoAAMgHAMAGAACgAEwGAAAAHoEoHAEAAP4AANAIAOAOfgAorQEAAAQAAPj9/1/2BQAA+P2/mvgEL4Qs/f//9wE=",
  "features/layered_lossy":
    "/wrFBAHYUFwSAEwABAUA+AO1nyAAABUqo4wbvJzr+fJDh8W0jesMbbVtYQljsz0XCgYJM4Bd9t/bEBLmbPo3/a8nAIDsNG+s0UbY1qwFNZEI1u2m8tHNe2xsAYqG401RMuwiCTat8WgBdDMQCJskIROpJs2lBwYQrCukQCpqKpbmUfF4IkVKjJE/8q8AfL+3yqFJDvUMLI7O7k/vCRGWHnjAepA54dPCjPAdG0aVIX30M4x5N1iRk7fYq4D3hTaC9gVxMEj1WJfHUgMsiZf6ODEVl/ah//ymgeDfYnyilyZDhosWkwnj1OahxaSxAtT9O3O1NASnPrx8kqlRMVlDYYcCseDbW4qg0XQzfgbMAABMBAMGEkiQiVQQCgA0AbWfIAAAFSqjjBu8nOv58kOHxbSN6wxttW1hCWOzPRcKBgkBcAFjbGSpyJmkOwbwB7FtCut5AKQSUD8CgBfpPwUEwBi49fAAgEnCrSQBALDEBAsWWJCJVIgCAJwEtZ8gAAAVKqOMG7yc6/nyQ4fFtI3rDG21bWEJY7M9FwoGCSMA1LCrGCPp6QIgAHiyGAFgt/izGYcQNVlUWtk9PgN/0TR/99uAnliX9WzAfA1QI9fjvQcyrgEAg14mN2IAIIQrpEAa4Pp0kkgexSMzM4FEm+kyEUcs8hME/arDOG5/5aic2jrl6tCEw5F2NX7yRwNtZQ4BhQpsg6RsmmC4KZbf6iT2Ax0vRz/06+3pVoMlfEsAwX9CcfG+mUBhARHxEVJ9DFLDyA/kWnaq2V6W7VLcNKbKn8BQaa+ArFvX0u3tpbiz9gQTHdUvTAEaLPLYXUOZOOfyLAQ6rVoEDv6mYWjdofudFg1Gpt5wdVqC+mOtq/q5oMG/2D6DBfVBXuRLkw5pfyYIIQ==",
  "features/associated_alpha":
    "AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAAJanhsbAoAAAByanhsY/8KCEByQg6CokUIABAAaAFLGIsVQnrYuAAAgMdrUOWvlbyNnQQLaQp/Tn4pugUAACDYh1B57QXjldCy/5wKCGHLzMxAlb/W8gJDq6sKEAc6LLGfVjMzgyp/rec5ublVSFNTdI71XYyZmQk=",
  "features/preview":
    "/woIAAQIAUQOoGglCAIBAIgAO6KxKVCgQIEChSGUwAFXDgAAAIDoQskUKFCgFVEcAACADwgAAQAoAUsYixVCenAeAADo64NmAAAAuwAABAoAABAA6SoAAEDMVXsAAAD8AwBAFQAAIADoHAAAgCg14QAAAPkHALABAAAQgMkAAADAEYhC",
  "features/orientation6":
    "AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAAJanhsbAoAAABhanhsY/8KCECLHEDRSggAAQAoAUsYixVCenAeAADo64NmAAAAuwAABAoAABAA6SoAAEDMVXsAAAD8AwBAFQAAIADoHAAAgCg14QAAAPkHALABAAAQgMkAAADAEYhC",
  "features/anim_gif":
    "/wrFBAFYUFwSCACgggAAoABLGIsVANSYixMn3l1ABIBBQsoCfwCC3bYAgV8MEsjAFyLYaki6FFYhCIBgwEACCTKRCgIAVABLGIsVANSIF4PBAwwtQ2pEA6739wcIgJhgwQILMpEKAQA8AUsYk46FgykwYgCwXHsBOQB6vw8ATHVAYSGFPYx9FHUKwHBVHtbffLHEpDY1sMYpuOtCSCuI92NXQo7BjTwfDC2CDBtwBhZLaHWBb2AAiAg=",
  "features/splines_crafted":
    "/wp4AX6QAyhaBNgjEAA1Ao5obAoUKFCgQCGkCUOKBBEODgCKIwecYeOGIVAIN0f+v6jgHM7MLXkAAADwCwEAAMAFAAAAjAAAAADEGwAAAHCABAAASAAAAEABAAAAdkRjU6BAgQIFCoVQAjuYNAcAAABA9A0ChSMaU6BAgQKF53/+53/0ZGxwAwAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADBwREAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAobrYAwAAAABgWtO6EgAEAAAAAAAAAAAAAAAAAAAAAAAAAADAA4CH3osnCwAAAIAxYj1fba9VACgAAAAAAAAAAAAAAAAAAAAAAAAAIFwCoBxwAADgi5DnwMefRESE/QUAAPwgIiLfeHf3RUREXkRE5EVERL5oZuaKiMgVEZErIiJXRESuiIhcERG5IiLyKRGRT4iIrPwgIvIoIvIgIvIgIjL2o4jIg4jIg4jI2w4RkRARCRGRGBEJEZEQEQkRkRARCRGREBFpP0ZEQkQkRERCRCREREJEJERE2o8RkRARCRGREBEJEZEQEQkRkfZjRCREREJEJEREQkQkRERCRCRERGJEJEREQkQkRESOiMgRETkiIkdE5IiIHBGRIyJySESOiMjC/79REpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKxcEpGCiKwsIqIiIiIiIjK2ioiIiIjI2CoiIiIiImOriIiIiIiMrSIiIiIiMraKiIiIiMjYKiIiIiIiY6uIiIiIiIytIiIiIiIytoqIiIiIyNgqIiIiIiJjq4iIiIiIjK0iIiIiIjK2ioiIiIjI2CoiIiIiImOriIiIiIiMrSIiIiIiMraKiIiIiMjYKiIiIiIiY6uIiIiIiIytIiIiIiIytoqIiIiIyNgqIiIiIiJjq4iIiIiIjK0iIiIiIjK2ioiIiIjI2CoiIiIiImOriIiIiIiMrSIiIiIiMraKiIiIiMjYKiIiIiIiY6uIiIiIiLxtiAhEBCKCEYGIQEQgIhARiAhEpH2MCEQEIgIRgYhARCAi7WNEICIQEYgIRAQiAhFpHyMCEYGIQEQgIhARiEj7GBGICEQEIgIRgYhARNrHiEBEICIQEYgIRAQi0j5GBCICEYGIQEQgIhCR9jEiEBGICEQEIgIRgYi0jxGBiEBEICIQEYgIRKR9jAhEBCICEYGIQEQgIu1jRCAiEBGICEQEIgIRaR8jAhGBiEBEICIQEYhI+xgRiAhEBCICEYGIQETax4hARCAiEBGICEQEItI+RgQiAhGBiEBEICIQEYjI+mlmZu4HAAB4MTOzB83MDDMzG2ZmNgAAoGhmVjMzq5mZ1czMamZmRTOzGzMz0sxMmpkpMzNpZqbMzKSZmTQzU2Zm0sxMmZlJMzNpZiYAAIKZWTQzi2Zm0cwsmplt4ReaGZiZwcwMZ2YwM8OZGczMYGaGMzOYma3TOyy1MPMODwAA4LM/DAA=",
  "color/custom-d0":
    "AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAAJanhsbAoAAAERanhsY/8KGHD8AAgpMipgeAkCIE4gEgIUzYKrFuCTBJg6tAgIAAEAkANLGJOOg4UJEVA2IoaxsTgzBgdjlB2GgQsECKB+tAJAM2UmL57MHDNZWmUmG+rMBEr1/1mJmBl8pv6/8xIz8/+HXvb/MX+Ymf6/8zLQCzPz/4delplGqDFTDVVmEgg9JjTzCWtwBA4qAhiiWT0WDG/nlW5jYl5c3RS05FYZX1L22bVW5JuNmeUYhHeZGUDIQVn6NBPg+gUHOs0U3OmJwQDXE4cMfYqPFvXK0KjGQAfjFq/JlIahkpCnYRgUqM8vVUsmaeckCcmOBawqp7ueBsDxC8VjLfkUnkhoScKYpc1xvh/AGgw=",
  "color/equal_energy-d0":
    "AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAAJanhsbAoAAAD7anhsY/8KGHD8AIjRIggAAQCQA0sYk46DhQkRUDYihrGxODMGB2OUHYaBCwQIoH60AkAzZSYvnswcM1laZSYb6swESvX/WYmYGXym/r/zEjPz/4de9v8xf5iZ/r/zMtALM/P/h16WmUaoMVMNVWYSCD0mNPMJa3AEDioCGKJZPRYMb+eVbmNiXlzdFLTkVhlfUvbZtVbkm42Z5RiEd5kZQMhBWfo0E+D6BQc6zRTc6YnBANcThwx9io8W9crQqMZAB+MWr8mUhqGSkKdhGBSozy9VSyZp5yQJyY4FrCqnu54GwPELxWMt+RSeSGhJwpilzXG+H8AaDA==",
  "color/display_p3-d0":
    "AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAAJanhsbAoAAAHLanhsY/8KGHD8gPCyIOEAmdxwrxIeK4aFFnEtLGHJq49lDQzvCku+F/hzLfpzfR59OwtHo9Gn8xGiBg+7QAAA4N2xoQNAAgAAAA4AQL/9ZIvdVMTog2H8dhva3MivcgEAACBj0oyBIWUqAMAxjJvJF59DJM0cOGzC5IF2gpSpABzDuJk8fc6QYSFqr9WBTrc5wwC82u2//8438a6E9gvpv//uK+q///Yr4u6WAhvImDRjYBhOHTqol+319d9//90RpT4aW8uoORbt5seQItt044oZk8p7YpqMP4UyygYIAAEAkANLGJOOg4UJEVA2IoaxsTgzBgdjlB2GgQsECKB+tAJAM2UmL57MHDNZWmUmG+rMBEr1/1mJmBl8pv6/8xIz8/+HXvb/MX+Ymf6/8zLQCzPz/4delplGqDFTDVVmEgg9JjTzCWtwBA4qAhiiWT0WDG/nlW5jYl5c3RS05FYZX1L22bVW5JuNmeUYhHeZGUDIQVn6NBPg+gUHOs0U3OmJwQDXE4cMfYqPFvXK0KjGQAfjFq/JlIahkpCnYRgUqM8vVUsmaeckCcmOBawqp7ueBsDxC8VjLfkUnkhoScKYpc1xvh/AGgw=",
  icc_rec2020_pq:
    "AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAClanhscAAAAAD/CsFBCPcJEg6QyQ33KvL+Oyq08LPkTlHoVcGiEpb7c30ejUajT2fBn2spgIUAwLtgxwEAAAAABwAAAAAAAAAgZSoAxzBuJgOfM0fKEYG8FbG4de5CiNgMvbXAx2pZUhDzEqitT2qv1YFOt3ngihmTyntimow/hTLKBgApUwEAgGMYN5MFPufImzdn2JQLksTNuG7ByoUb1wIAAABlYnJvYkV4aWYbXAAABIK2+ZAskezYsySrJ2zAgXM44Po0qA0bY/gERz/Q14W+Ls//fm9ne1Rg+z1clatxSqZ+zPzei8Z0jqcxSrLO85J06oYhC1LXHfrUTVMQwkMiGqMBAAAAAThqeGxwgAAAAQgAAQCYBEsosG20j8LvKigoCYhEKAuEAVTEEUBh16ZjPJzCMKAo0dFRFwg3oOH4AqBzVze+w3Libbx3iGijluUfH230wpFuAhJoENCAfsw1uJseSYwoZLnHEyhxkebcaNVm9Mak8LsHlMhnhPuSzS5I+O57wQuFb2Bkm98PHGTyHWRi6KK5Cg3azDKufR4/n4OoJgmAo4CbWTgv2FtzYJxoM+hNqjAchfb8Cy40VJh8qXZZ3o/UgPJUXL4DKF5Fa3de5yiOEsaw6l1GjsbiT5/MV0Mniv64jJDyYN05cpTSaxek0SO3LKUKxYa5TIbnn9UTFF6eYF1/XSTc9RaeVC5SoZzzIbDGzdg2azDO/7efc8sTD4UZ9HRlDo7AKCV/RicyB0iZebv6gs9WFQ==",
};
function fixture(name: string) {
  return new Uint8Array(
    readFileSync(new URL("./fixtures/jxl/" + name + ".jxl", import.meta.url)),
  );
}
const files: Record<string, Uint8Array<ArrayBuffer>> = {};
for (const [name, bytes] of Object.entries(samples))
  files[name] = Uint8Array.from(Buffer.from(bytes, "base64"));
for (const name of ["linear-rgba", "linear-p3", "rec2020-pq", "rec2020-hlg"])
  files[name] = fixture(name);
const references: [string, number, number, string][] = [
  [
    "lossy_modular_gray",
    96,
    48,
    "6a634758922a60a0fc8200a0f161375160f708006383247072ef042ec7b533e8",
  ],
  [
    "vardct_resampling",
    96,
    48,
    "da1814181be60c991be1266a851656e221b590f459ea3b8239aeee54e8bcf6dc",
  ],
  [
    "vardct_progressive",
    96,
    48,
    "17c0d87755bc53c609e1083e1dfb5a3c2fd17c15a067dc376ce74deb628ab5fc",
  ],
  [
    "vardct_jpeg420",
    101,
    53,
    "1d4efc16f0a7d101873a1839dba4413ae6848a4f43bd214188ae369a43c07c22",
  ],
  [
    "vardct_noise",
    96,
    48,
    "730da73ef20367f26baf6469f9c3631ef625ff99c47489fc4c802355c5caa24d",
  ],
  [
    "vardct_odd_multigroup",
    301,
    151,
    "b2681368ac33be6d1df259e6ea8b2736f9ccbe3173992f0b8eda2a49e578bf05",
  ],
  [
    "features/extra_channels",
    2,
    3,
    "c3d709fa683cc8b9d161f56c95b595f901d46f8bfe46b86d28a1e9d157099860",
  ],
  [
    "features/layered_lossy",
    32,
    24,
    "ddcb39da468d4a9d4cf5450595fe5ad4519a420ef33fa5121935c80de487f990",
  ],
  [
    "features/associated_alpha",
    3,
    2,
    "abae1d6e1c82ee030af947fc69848d91b1525970b6ff769ceb9015fd4c032a0d",
  ],
  [
    "features/preview",
    3,
    2,
    "2a89b71475490e5c47bf4e64bb9b22ec6e1e48fb9578d61c3d2e5d1f2d026325",
  ],
  [
    "features/orientation6",
    2,
    3,
    "c3d709fa683cc8b9d161f56c95b595f901d46f8bfe46b86d28a1e9d157099860",
  ],
  [
    "features/anim_gif",
    32,
    24,
    "88ac9c00be32aedf3ea0d57666f1ac017729cffc312ab9c24051e78f9c0b9fc0",
  ],
  [
    "features/splines_crafted",
    64,
    48,
    "6cb17334986834fca001ae2793348b3d3ffed9e7795108ba122cb8196b30cb8d",
  ],
  [
    "color/custom-d0",
    8,
    4,
    "9f58e88d227da2326198dad13d5b13860355bba265a88d2693a9c95ce7abd0e9",
  ],
  [
    "color/equal_energy-d0",
    8,
    4,
    "11d314fa5cdee00b9d8104b9ec84123613f8e99ddd68e9f9dc8bde3efc22b92e",
  ],
  [
    "color/display_p3-d0",
    8,
    4,
    "92c774dd1e97d41901fd07524045c76468e35f440e1a5ab0cb37e64a8c1f8171",
  ],
  [
    "icc_rec2020_pq",
    16,
    8,
    "5cf5bce563822c16803cd02e246f0f38ce2d61afe915fb7fdfa06612da7f5a8f",
  ],
  [
    "linear-rgba",
    2,
    2,
    "2a9229ab44341ec995c30cc371cfd31cf7c784493786060a10edc89660b8f344",
  ],
  [
    "linear-p3",
    2,
    1,
    "ec2f53b9e5bee04b7179a078947c9cdf2cb9be6e4c8cb4dfc863e66e858d2158",
  ],
  [
    "rec2020-pq",
    2,
    2,
    "3070b3b2b786f39af0a26ef028e55d594651626a2aa576be238ec2e3d476be20",
  ],
  [
    "rec2020-hlg",
    2,
    2,
    "28fd5eee2fd13544991cbe49b855705bc71ec7954ac07c5d62cbcbae04d8fa40",
  ],
];
for (const [name, width, height, digest] of references) {
  it("matches the recorded RGBA16F frame for " + name, async () => {
    const image = await createJxlLoader({ decoder: "portable" }).load(
      new Response(files[name]),
      "image.jxl",
    );
    expect([image.width, image.height]).toEqual([width, height]);
    const pixels = new Uint16Array(image.data.buffer);
    const packed = new DataView(new ArrayBuffer(image.data.length));
    for (let i = 0; i < pixels.length; i++)
      packed.setUint16(2 * i, pixels[i], true);
    expect(
      createHash("sha256").update(new Uint8Array(packed.buffer)).digest("hex"),
    ).toBe(digest);
  });
}
it("maps all eight EXIF orientations and preserves source pixels", () => {
  const input = new Float32Array([1, 2, 3, 4, 5, 6]);
  for (const [index, order] of [
    "123456",
    "321654",
    "654321",
    "456123",
    "142536",
    "415263",
    "635241",
    "362514",
  ].entries())
    expect(orient(input, 3, 2, 1, index + 1).join("")).toBe(order);
  expect(input.join("")).toBe("123456");
});
it("handles integer, binary16, binary32 and reduced mantissa samples", () => {
  const convert = (bitsPerSample: number, expBits: number) =>
    sampleConverter({ bitsPerSample, expBits, floatSample: expBits > 0 });
  expect(convert(8, 0)(255)).toBe(1);
  expect(convert(16, 5)(0x3c00)).toBe(1);
  expect(convert(32, 8)(0x3f800000)).toBe(1);
  const bf = convert(16, 8);
  expect(bf(0x3f80)).toBe(1);
  expect(bf(0x8001)).toBeLessThan(0);
  expect(bf(0x7f80)).toBe(Infinity);
  expect(bf(0x7fff)).toBeNaN();
});
it("checks image bounds and truncated payloads", () => {
  const bytes = files["linear-rgba"];
  for (const limit of [0, NaN, 3])
    expect(() => decodeJxl(bytes, limit)).toThrow(/maxPixels/);
  expect(() => decodeJxl(bytes, 4)).not.toThrow();
  for (const data of [bytes, files["features/preview"]])
    expect(() => decodeJxl(data.slice(0, -1))).toThrow();
});
it("checks the render dimensions before reading the first frame", () => {
  const header = (width: number) => {
    const w = new JxlBitWriter();
    w.writeBits(16, 0x0aff);
    w.writeBool(false);
    w.writeBits(11, 0); // one row
    w.writeBits(3, 0); // explicit width
    w.writeBits(2, 3);
    w.writeBits(30, width - 1);
    w.writeBool(true); // default metadata
    w.writeBool(true); // default transforms
    return w.finish();
  };
  // At the per-axis limit the decoder reaches the missing frame header.
  expect(() => decodeJxl(header(1 << 20))).toThrow(/unexpected end/);
  expect(() => decodeJxl(header((1 << 20) + 1))).toThrow(/render dimensions/);
});
it("counts all rendered planes before reading a frame's section table", () => {
  const h = readImageHeader(
    new JxlBitReader(jxlCodestream(files["linear-rgba"])),
  );
  const image = { ...h, width: 4096, height: 2048 };
  const frame = Uint8Array.of(1); // default frame header, no section table
  expect(() => decodeFrame(frame, 0, image)).toThrow(/unexpected end/);
  const extraChannels = [...image.extraChannels, image.extraChannels[0]];
  expect(() => decodeFrame(frame, 0, { ...image, extraChannels })).toThrow(
    /render dimensions/,
  );
});
it("round trips RGB transfer curves through composition", () => {
  const h = readImageHeader(
    new JxlBitReader(jxlCodestream(files["linear-rgba"])),
  );
  for (const transferFunction of [
    "srgb",
    "bt709",
    "dci",
    "linear",
    "gamma",
    "pq",
    "hlg",
  ] as const) {
    const header = {
      ...h,
      colorEncoding: { ...h.colorEncoding, transferFunction, gamma: 0.45 },
      toneMapping: { ...h.toneMapping, intensityTarget: 1000 },
    };
    const planes = [0.001, 0.25, 0.9].map((v) => new Float32Array([v]));
    xybFromLinear(header, planes);
    const out = new Float32Array(4);
    toLinearSrgb(header, planes, false, out);
    const scale = ["pq", "hlg"].includes(transferFunction) ? 1000 / 203 : 1;
    for (const [c, value] of [0.001, 0.25, 0.9].entries())
      expect(out[c]).toBeCloseTo(value * scale, 4);
  }
  expect(() =>
    xybFromLinear(
      {
        ...h,
        colorEncoding: { ...h.colorEncoding, transferFunction: "unknown" },
      },
      [],
    ),
  ).toThrow();
  expect(() =>
    xybFromLinear(
      { ...h, colorEncoding: { ...h.colorEncoding, wantIcc: true } },
      [],
    ),
  ).toThrow();
  expect(() =>
    jxlMatrix({ ...h.colorEncoding, primaries: "custom" }),
  ).toThrow();
  expect(() =>
    jxlMatrix({ ...h.colorEncoding, whitePoint: "custom", whiteXy: [1, 0] }),
  ).toThrow();
  expect(jxlMatrix({ ...h.colorEncoding, whitePoint: "dci" }).to).toHaveLength(
    9,
  );
});
