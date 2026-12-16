"use strict";
// ============================================================
// FINORA ENTERPRISE OSâ„¢
//
// IDENTITY & NUMBERING ENGINE
// NUMBERING FORMATTER
//
// RESPONSIBILITY:
//
// - Validate FINORA numbering segments
// - Normalize system-owned Business / Branch codes
// - Format Customer Numbers
// - Format Loan Numbers
// - Format Collection Numbers
// - Format matching Receipt Numbers
//
// IMPORTANT:
//
// - PURE FUNCTIONS ONLY.
// - No sequence allocation.
// - No persistence.
// - No StorageManager access.
// - No repository access.
// - No React.
// - Previewing a number does not consume a sequence.
//
// VERSION : 1.0
// STATUS  : Production Foundation
// ============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeNumberingCode = normalizeNumberingCode;
exports.formatCustomerId = formatCustomerId;
exports.formatLoanNumber = formatLoanNumber;
exports.formatCollectionNumber = formatCollectionNumber;
exports.formatReceiptNumber = formatReceiptNumber;
exports.formatCollectionReceiptPair = formatCollectionReceiptPair;
const numbering_constants_1 = require("../../constants/numbering/numbering.constants");
// ============================================================
// CODE NORMALIZATION
// ============================================================
function normalizeNumberingCode(value) {
    const normalized = value
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
    if (!normalized) {
        throw new Error("FINORA numbering code cannot be empty.");
    }
    return normalized;
}
// ============================================================
// INTEGER VALIDATION
// ============================================================
function assertIntegerInRange(value, minimum, maximum, fieldName) {
    if (!Number.isSafeInteger(value)) {
        throw new Error(`${fieldName} must be a safe integer.`);
    }
    if (value < minimum ||
        value > maximum) {
        throw new RangeError(`${fieldName} must be between ${minimum} and ${maximum}.`);
    }
}
// ============================================================
// SEGMENT FORMATTING
// ============================================================
function formatNumericSegment(value, length) {
    return String(value).padStart(length, "0");
}
function joinNumberParts(parts) {
    return parts.join(numbering_constants_1.FINORA_NUMBER_SEPARATOR);
}
// ============================================================
// CUSTOMER NUMBER
// ============================================================
function formatCustomerId(businessCode, branchCode, customerNumber) {
    assertIntegerInRange(customerNumber, numbering_constants_1.CUSTOMER_NUMBER_MIN, numbering_constants_1.CUSTOMER_NUMBER_MAX, "Customer number");
    return joinNumberParts([
        "PAISA",
        numbering_constants_1.FINORA_CUSTOMER_PREFIX,
        formatNumericSegment(customerNumber, numbering_constants_1.CUSTOMER_NUMBER_LENGTH),
    ]);
}
// ============================================================
// LOAN NUMBER
//
// Loan sequence is scoped to one Customer.
//
// Every Customer begins:
// 001, 002, 003 ...
// ============================================================
function formatLoanNumber(businessCode, branchCode, customerNumber, loanSequence) {
    assertIntegerInRange(customerNumber, numbering_constants_1.CUSTOMER_NUMBER_MIN, numbering_constants_1.CUSTOMER_NUMBER_MAX, "Customer number");
    assertIntegerInRange(loanSequence, numbering_constants_1.LOAN_SEQUENCE_MIN, numbering_constants_1.LOAN_SEQUENCE_MAX, "Loan sequence");
    return joinNumberParts([
        "PAISA",
        numbering_constants_1.FINORA_LOAN_PREFIX,
        formatNumericSegment(customerNumber, numbering_constants_1.CUSTOMER_NUMBER_LENGTH),
        formatNumericSegment(loanSequence, numbering_constants_1.LOAN_SEQUENCE_LENGTH),
    ]);
}
// ============================================================
// COLLECTION NUMBER
//
// Collection sequence is scoped to one Loan.
//
// Every Loan begins:
// 001, 002, 003 ...
// ============================================================
function formatCollectionNumber(businessCode, branchCode, customerNumber, loanSequence, collectionSequence) {
    assertIntegerInRange(customerNumber, numbering_constants_1.CUSTOMER_NUMBER_MIN, numbering_constants_1.CUSTOMER_NUMBER_MAX, "Customer number");
    assertIntegerInRange(loanSequence, numbering_constants_1.LOAN_SEQUENCE_MIN, numbering_constants_1.LOAN_SEQUENCE_MAX, "Loan sequence");
    assertIntegerInRange(collectionSequence, numbering_constants_1.COLLECTION_SEQUENCE_MIN, numbering_constants_1.COLLECTION_SEQUENCE_MAX, "Collection sequence");
    return joinNumberParts([
        "PAISA",
        numbering_constants_1.FINORA_COLLECTION_PREFIX,
        formatNumericSegment(customerNumber, numbering_constants_1.CUSTOMER_NUMBER_LENGTH),
        formatNumericSegment(loanSequence, numbering_constants_1.LOAN_SEQUENCE_LENGTH),
        formatNumericSegment(collectionSequence, numbering_constants_1.COLLECTION_SEQUENCE_LENGTH),
    ]);
}
// ============================================================
// RECEIPT NUMBER
//
// Receipt owns no separate sequence.
//
// It mirrors the Collection transaction sequence exactly.
// ============================================================
function formatReceiptNumber(businessCode, branchCode, customerNumber, loanSequence, collectionSequence) {
    assertIntegerInRange(customerNumber, numbering_constants_1.CUSTOMER_NUMBER_MIN, numbering_constants_1.CUSTOMER_NUMBER_MAX, "Customer number");
    assertIntegerInRange(loanSequence, numbering_constants_1.LOAN_SEQUENCE_MIN, numbering_constants_1.LOAN_SEQUENCE_MAX, "Loan sequence");
    assertIntegerInRange(collectionSequence, numbering_constants_1.COLLECTION_SEQUENCE_MIN, numbering_constants_1.COLLECTION_SEQUENCE_MAX, "Collection sequence");
    return joinNumberParts([
        "PAISA",
        numbering_constants_1.FINORA_RECEIPT_PREFIX,
        formatNumericSegment(customerNumber, numbering_constants_1.CUSTOMER_NUMBER_LENGTH),
        formatNumericSegment(loanSequence, numbering_constants_1.LOAN_SEQUENCE_LENGTH),
        formatNumericSegment(collectionSequence, numbering_constants_1.COLLECTION_SEQUENCE_LENGTH),
    ]);
}
// ============================================================
// COLLECTION + RECEIPT PAIR
// ============================================================
function formatCollectionReceiptPair(businessCode, branchCode, customerNumber, loanSequence, collectionSequence) {
    return {
        customerNumber,
        loanSequence,
        collectionSequence,
        collectionNumber: formatCollectionNumber(businessCode, branchCode, customerNumber, loanSequence, collectionSequence),
        receiptNumber: formatReceiptNumber(businessCode, branchCode, customerNumber, loanSequence, collectionSequence),
    };
}
// ============================================================
// END
// ============================================================
