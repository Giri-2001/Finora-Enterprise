/**
 * PAISARULE TASK4 T4R19-C
 *
 * Gold Step-1 Cloud draft metadata.
 * Existing Gold valuation calculations are reused.
 *
 * No storage.
 * No HTTP requests.
 * No allocation or financial commit.
 * No customer photographs or credentials.
 */

import type {
  GoldLoanItem,
} from "../../types/gold-loan/goldLoan.types";

import {
  recalculateGoldLoanItem,
} from "./goldCalculations";

export type GoldCloudStepOneDraft = {
  selectedCustomerId: string | null;
  items: GoldLoanItem[];
  selectedRoomId: string | null;
  selectedLockerId: string | null;
  selectedRackId: string | null;
  bagNumber: string;
  packetReference: string;
  sealReference: string;
  maxLtvPercentage: number;
  requestedAmount: number;
  sanctionedAmount: number;
  valuerName: string;
  valuerLicenseNumber: string;
  valuationDate: string;
  valuationRemarks: string;
};

export type GoldCloudStepOnePort = {
  initial: GoldCloudStepOneDraft | null;
  onSnapshot(
    value: GoldCloudStepOneDraft
  ): void;
};

function object(
  input: unknown
): Record<string, unknown> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw Error("INVALID_GOLD_DRAFT_OBJECT");
  }

  return input as Record<string, unknown>;
}

function string(
  value: unknown
): string {
  if (typeof value !== "string") {
    throw Error("INVALID_GOLD_DRAFT_STRING");
  }

  if (/^\s*(data:|blob:)/i.test(value)) {
    throw Error("INLINE_GOLD_MEDIA_NOT_ALLOWED");
  }

  return value;
}

function nullableId(
  value: unknown
): string | null {
  if (value === null) {
    return null;
  }

  const id = string(value);

  if (!id.trim()) {
    throw Error("INVALID_GOLD_DRAFT_ID");
  }

  return id;
}

function number(
  value: unknown
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    throw Error("INVALID_GOLD_DRAFT_NUMBER");
  }

  return value;
}

const itemTypes = new Set([
  "CHAIN",
  "NECKLACE",
  "BANGLES",
  "BRACELET",
  "RING",
  "EARRINGS",
  "PENDANT",
  "ANKLET",
  "COIN",
  "BISCUIT",
  "BAR",
  "MANGALSUTRA",
  "WAIST_BELT",
  "NOSE_PIN",
  "OTHER",
]);

const purities = new Set([
  24, 23, 22, 21, 20, 18,
  16, 14, 12, 10, 9, 8,
]);

const hallmarks = new Set([
  "HALLMARKED",
  "NOT_HALLMARKED",
  "UNKNOWN",
]);

function projectItem(
  input: unknown
): GoldLoanItem {
  const item = object(input);

  const itemType = string(item.itemType);
  const purityKarat = number(item.purityKarat);
  const hallmarkStatus = string(item.hallmarkStatus);

  if (
    !itemTypes.has(itemType) ||
    !purities.has(purityKarat) ||
    !hallmarks.has(hallmarkStatus)
  ) {
    throw Error("INVALID_GOLD_ITEM_CLASSIFICATION");
  }

  const id = nullableId(item.id);

  if (!id) {
    throw Error("GOLD_ITEM_ID_REQUIRED");
  }

  // PAISARULE T4R19-G3H-R1
  // Validate raw quantity before calculation
  // normalization can replace an invalid value.
  const rawQuantity = number(item.quantity);

  if (
    !Number.isSafeInteger(rawQuantity) ||
    rawQuantity < 1
  ) {
    throw Error("INVALID_GOLD_DRAFT_ITEM_QUANTITY");
  }

  const projected: GoldLoanItem = {
    id,
    itemType: itemType as GoldLoanItem["itemType"],
    itemName: string(item.itemName),
    description: string(item.description),
    quantity: rawQuantity,

    grossWeightGrams:
      number(item.grossWeightGrams),

    stoneWeightGrams:
      number(item.stoneWeightGrams),

    otherDeductionWeightGrams:
      number(item.otherDeductionWeightGrams),

    netWeightGrams: 0,

    purityKarat:
      purityKarat as GoldLoanItem["purityKarat"],

    purityPercentage: 0,
    fineGoldWeightGrams: 0,

    hallmarkStatus:
      hallmarkStatus as GoldLoanItem["hallmarkStatus"],

    hallmarkReference:
      string(item.hallmarkReference),

    marketRatePerGram:
      number(item.marketRatePerGram),

    assessedValue: 0,
    remarks: string(item.remarks),
  };

  return recalculateGoldLoanItem(projected);
}

export function projectGoldCloudStepOneDraft(
  input: unknown
): GoldCloudStepOneDraft {
  const value = object(input);

  if (!Array.isArray(value.items)) {
    throw Error("INVALID_GOLD_DRAFT_ITEMS");
  }

  const items = value.items.map(projectItem);

  if (
    new Set(items.map(item => item.id)).size !== items.length
  ) {
    throw Error("DUPLICATE_GOLD_DRAFT_ITEM");
  }

  const selectedCustomerId =
    nullableId(value.selectedCustomerId);

  if (
    selectedCustomerId !== null &&
    !/^PAISA-CUS-(?!000000$)[0-9]{6}$/
      .test(selectedCustomerId)
  ) {
    throw Error("INVALID_GOLD_DRAFT_CUSTOMER");
  }

  return {
    selectedCustomerId,
    items,

    selectedRoomId:
      nullableId(value.selectedRoomId),

    selectedLockerId:
      nullableId(value.selectedLockerId),

    selectedRackId:
      nullableId(value.selectedRackId),

    bagNumber: string(value.bagNumber),
    packetReference: string(value.packetReference),
    sealReference: string(value.sealReference),

    maxLtvPercentage:
      number(value.maxLtvPercentage),

    requestedAmount:
      number(value.requestedAmount),

    sanctionedAmount:
      number(value.sanctionedAmount),

    valuerName: string(value.valuerName),

    valuerLicenseNumber:
      string(value.valuerLicenseNumber),

    valuationDate: string(value.valuationDate),

    valuationRemarks:
      string(value.valuationRemarks),
  };
}

export function resolveGoldCloudDraftCustomer<
  T extends { customerId: string }
>(
  customerId: string | null,
  customers: readonly T[]
): T | undefined {
  if (customerId === null) {
    return undefined;
  }

  const matches = customers.filter(
    customer => customer.customerId === customerId
  );

  if (matches.length !== 1) {
    throw Error("GOLD_DRAFT_CUSTOMER_UNAVAILABLE");
  }

  return matches[0];
}