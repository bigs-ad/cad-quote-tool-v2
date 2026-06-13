import pricingRules from "../../../config/pricing-rules.json";
import type { PricingRules } from "@/lib/domain/types";

export function loadPricingRules(): PricingRules {
  return pricingRules as PricingRules;
}

