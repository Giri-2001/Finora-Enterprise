"use strict";
// ============================================================
// FINORA ENTERPRISE OS™
//
// IDENTITY & NUMBERING ENGINE
// NUMBERING CONSTANTS
//
// RESPONSIBILITY:
//
// - Define immutable FINORA numbering prefixes
// - Define permanent numeric segment lengths
// - Define safe numeric boundaries
// - Keep numbering vocabulary centralized
//
// IMPORTANT:
//
// - CONSTANTS ONLY.
// - No generation logic.
// - No persistence.
// - No owner-selected starting Customer number.
// - No business or branch code derivation.
// - Loan sequence is scoped per Customer.
// - Collection sequence is scoped per Loan.
// - Receipt uses the same Collection transaction sequence.
// - No React.
// - No StorageManager access.
//
// VERSION : 1.0
// STATUS  : Production Foundation
// ============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.FINORA_NUMBER_SEPARATOR = exports.COLLECTION_SEQUENCE_MAX = exports.COLLECTION_SEQUENCE_MIN = exports.LOAN_SEQUENCE_MAX = exports.LOAN_SEQUENCE_MIN = exports.CUSTOMER_NUMBER_MAX = exports.CUSTOMER_NUMBER_MIN = exports.COLLECTION_SEQUENCE_LENGTH = exports.LOAN_SEQUENCE_LENGTH = exports.CUSTOMER_NUMBER_LENGTH = exports.FINORA_RECEIPT_PREFIX = exports.FINORA_COLLECTION_PREFIX = exports.FINORA_LOAN_PREFIX = exports.FINORA_CUSTOMER_PREFIX = exports.FINORA_NUMBER_PREFIX = void 0;
// ============================================================
// BRAND PREFIX
// ============================================================
exports.FINORA_NUMBER_PREFIX = "FIN";
// ============================================================
// ENTITY PREFIXES
// ============================================================
exports.FINORA_CUSTOMER_PREFIX = "CUS";
exports.FINORA_LOAN_PREFIX = "LOAN";
exports.FINORA_COLLECTION_PREFIX = "COL";
exports.FINORA_RECEIPT_PREFIX = "RCP";
// ============================================================
// NUMERIC SEGMENT LENGTHS
//
// Customer:
//
// - Permanent 6-digit branch-level Customer series.
//
// Loan:
//
// - 3-digit sequence scoped to one Customer.
// - Every Customer starts from 001.
//
// Collection:
//
// - 3-digit transaction sequence scoped to one Loan.
// - Every Loan starts from 001.
//
// Receipt:
//
// - No separate Receipt sequence.
// - Uses the same Collection transaction sequence.
// ============================================================
exports.CUSTOMER_NUMBER_LENGTH = 6;
exports.LOAN_SEQUENCE_LENGTH = 3;
exports.COLLECTION_SEQUENCE_LENGTH = 3;
// ============================================================
// CUSTOMER NUMBER BOUNDARIES
//
// Owner chooses the starting Customer number during initial
// Customer Series setup.
//
// The permanent Customer segment remains exactly 6 digits.
//
// Examples:
//
// 1      -> 000001
// 100001 -> 100001
// 999999 -> 999999
// ============================================================
exports.CUSTOMER_NUMBER_MIN = 1;
exports.CUSTOMER_NUMBER_MAX = 999999;
// ============================================================
// LOAN SEQUENCE BOUNDARIES
//
// Sequence is local to each Customer.
//
// Customer A:
// 001 ... 999
//
// Customer B:
// 001 ... 999
//
// The complete hierarchical Loan Number remains unique because
// the Customer root number is part of the Loan Number.
// ============================================================
exports.LOAN_SEQUENCE_MIN = 1;
exports.LOAN_SEQUENCE_MAX = 999;
// ============================================================
// COLLECTION SEQUENCE BOUNDARIES
//
// Sequence is local to each Loan.
//
// Loan 001:
// 001 ... 999
//
// Loan 002:
// 001 ... 999
//
// Receipt mirrors this same Collection sequence.
// ============================================================
exports.COLLECTION_SEQUENCE_MIN = 1;
exports.COLLECTION_SEQUENCE_MAX = 999;
// ============================================================
// NUMBERING SEPARATOR
// ============================================================
exports.FINORA_NUMBER_SEPARATOR = "-";
// ============================================================
// END
// ============================================================
