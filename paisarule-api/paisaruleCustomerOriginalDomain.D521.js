"use strict";

const CustomerStatus = Object.freeze({"ACTIVE":"ACTIVE","INACTIVE":"INACTIVE","BLACKLISTED":"BLACKLISTED","CLOSED":"CLOSED"});

const CustomerRisk = Object.freeze({"LOW":"LOW","MEDIUM":"MEDIUM","HIGH":"HIGH"});

const CustomerGender = Object.freeze({"MALE":"MALE","FEMALE":"FEMALE","OTHER":"OTHER"});

const MaritalStatus = Object.freeze({"SINGLE":"SINGLE","MARRIED":"MARRIED","WIDOW":"WIDOW","DIVORCED":"DIVORCED"});

const Occupation = Object.freeze({"FARMER":"FARMER","BUSINESS":"BUSINESS","EMPLOYEE":"EMPLOYEE","DRIVER":"DRIVER","LABOUR":"LABOUR","HOUSEWIFE":"HOUSEWIFE","STUDENT":"STUDENT","RETIRED":"RETIRED","OTHER":"OTHER"});

const KYCStatus = Object.freeze({"PENDING":"PENDING","VERIFIED":"VERIFIED","REJECTED":"REJECTED"});

const NomineeRelation = Object.freeze({"FATHER":"FATHER","MOTHER":"MOTHER","HUSBAND":"HUSBAND","WIFE":"WIFE","SON":"SON","DAUGHTER":"DAUGHTER","BROTHER":"BROTHER","SISTER":"SISTER","UNCLE":"UNCLE","AUNT":"AUNT","FRIEND":"FRIEND","OTHER":"OTHER"});

const CustomerTimelineEventType = Object.freeze({"CUSTOMER_CREATED":"CUSTOMER_CREATED","PROFILE_UPDATED":"PROFILE_UPDATED","LOAN_CREATED":"LOAN_CREATED","LOAN_UPDATED":"LOAN_UPDATED","LOAN_CLOSED":"LOAN_CLOSED","COLLECTION_RECEIVED":"COLLECTION_RECEIVED","GOLD_DEPOSITED":"GOLD_DEPOSITED","GOLD_RELEASED":"GOLD_RELEASED","DOCUMENT_UPLOADED":"DOCUMENT_UPLOADED","DOCUMENT_UPDATED":"DOCUMENT_UPDATED","DOCUMENT_DELETED":"DOCUMENT_DELETED","NOMINEE_UPDATED":"NOMINEE_UPDATED","ADDRESS_UPDATED":"ADDRESS_UPDATED","STATUS_CHANGED":"STATUS_CHANGED","NOTE_ADDED":"NOTE_ADDED","NOTE_UPDATED":"NOTE_UPDATED","CUSTOMER_ARCHIVED":"CUSTOMER_ARCHIVED","CUSTOMER_RESTORED":"CUSTOMER_RESTORED"});

const CustomerTimelinePriority = Object.freeze({"LOW":"LOW","MEDIUM":"MEDIUM","HIGH":"HIGH","CRITICAL":"CRITICAL"});

function toGender(value) {
    const normalized = value?.trim().toUpperCase();
    if (normalized ===
        CustomerGender.MALE) {
        return CustomerGender.MALE;
    }
    if (normalized ===
        CustomerGender.FEMALE) {
        return CustomerGender.FEMALE;
    }
    return CustomerGender.OTHER;
}


function toMaritalStatus(value) {
    const normalized = value?.trim().toUpperCase();
    if (normalized ===
        MaritalStatus.MARRIED) {
        return MaritalStatus.MARRIED;
    }
    if (normalized ===
        MaritalStatus.WIDOW) {
        return MaritalStatus.WIDOW;
    }
    if (normalized ===
        MaritalStatus.DIVORCED) {
        return MaritalStatus.DIVORCED;
    }
    return MaritalStatus.SINGLE;
}


function toOccupation(value) {
    const normalized = value?.trim().toUpperCase();
    switch (normalized) {
        case Occupation.FARMER:
            return Occupation.FARMER;
        case Occupation.BUSINESS:
            return Occupation.BUSINESS;
        case Occupation.EMPLOYEE:
            return Occupation.EMPLOYEE;
        case Occupation.DRIVER:
            return Occupation.DRIVER;
        case Occupation.LABOUR:
            return Occupation.LABOUR;
        case Occupation.HOUSEWIFE:
            return Occupation.HOUSEWIFE;
        case Occupation.STUDENT:
            return Occupation.STUDENT;
        case Occupation.RETIRED:
            return Occupation.RETIRED;
        default:
            return Occupation.OTHER;
    }
}


function toEducation(value) {
    const normalized = value?.trim();
    if (!normalized) {
        return undefined;
    }
    const validValues = [
        "No Formal Education",
        "Primary",
        "Secondary",
        "Intermediate",
        "Diploma",
        "Graduate",
        "Post Graduate",
        "Doctorate",
        "Other",
    ];
    return validValues.find((item) => item.toLowerCase() ===
        normalized.toLowerCase());
}


function toNomineeRelation(value) {
    const normalized = value?.trim().toUpperCase();
    switch (normalized) {
        case NomineeRelation.FATHER:
            return NomineeRelation.FATHER;
        case NomineeRelation.MOTHER:
            return NomineeRelation.MOTHER;
        case NomineeRelation.HUSBAND:
            return NomineeRelation.HUSBAND;
        case NomineeRelation.WIFE:
            return NomineeRelation.WIFE;
        case NomineeRelation.SON:
            return NomineeRelation.SON;
        case NomineeRelation.DAUGHTER:
            return NomineeRelation.DAUGHTER;
        case NomineeRelation.BROTHER:
            return NomineeRelation.BROTHER;
        case NomineeRelation.SISTER:
            return NomineeRelation.SISTER;
        case NomineeRelation.UNCLE:
            return NomineeRelation.UNCLE;
        case NomineeRelation.AUNT:
            return NomineeRelation.AUNT;
        case NomineeRelation.FRIEND:
            return NomineeRelation.FRIEND;
        default:
            return NomineeRelation.OTHER;
    }
}


module.exports = Object.freeze({CustomerStatus,CustomerRisk,CustomerGender,MaritalStatus,Occupation,KYCStatus,NomineeRelation,CustomerTimelineEventType,CustomerTimelinePriority,toGender,toMaritalStatus,toOccupation,toEducation,toNomineeRelation});