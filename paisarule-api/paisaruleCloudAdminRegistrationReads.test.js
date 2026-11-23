"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createCloudRegistrationReads
} = require("./paisaruleCloudAdminRegistrationReads");

const input = {
  adminId: "master-admin",
  limit: 100
};

function createMock(options = {}) {
  const state = {
    connects: 0,
    releases: 0,
    pendingCalls: 0,
    historyCalls: 0
  };

  const pool = {
    connect: async () => {
      state.connects++;
      return {
        query: async () => ({ rows: [] }),
        release: () => { state.releases++; }
      };
    }
  };

  const adapter = createCloudRegistrationReads(pool, {
    pendingReader: async request => {
      state.pendingCalls++;
      assert.equal(request.authorized, true);
      assert.equal(request.limit, 100);

      if (options.pendingFailure) {
        throw new Error("TEST_READ_FAILURE");
      }

      return options.pendingResult || [];
    },
    historyReader: async request => {
      state.historyCalls++;
      assert.equal(request.authorized, true);
      assert.equal(request.status, "APPROVED");
      return options.historyResult || {
        applications: [],
        count: 0
      };
    }
  });

  return { state, adapter };
}

test("missing pool fails closed", () => {
  assert.throws(
    () => createCloudRegistrationReads(null)
  );
});

test("pending reads release database client", async () => {
  const mock = createMock();

  const result = await mock.adapter.listPending(input);

  assert.deepEqual(result, []);
  assert.equal(mock.state.connects, 1);
  assert.equal(mock.state.releases, 1);
  assert.equal(mock.state.pendingCalls, 1);
});

test("read failure still releases database client", async () => {
  const mock = createMock({ pendingFailure: true });

  await assert.rejects(
    mock.adapter.listPending(input)
  );

  assert.equal(mock.state.releases, 1);
});

test("invalid admin ID denies read", async () => {
  const mock = createMock();

  await assert.rejects(
    mock.adapter.listPending({
      adminId: "",
      limit: 100
    })
  );

  assert.equal(mock.state.connects, 0);
});

test("history returns existing repository records", async () => {
  const record = { approvalStatus: "APPROVED" };
  const mock = createMock({
    historyResult: {
      applications: [record],
      count: 1
    }
  });

  const result = await mock.adapter.listHistory({
    ...input,
    status: "APPROVED"
  });

  assert.deepEqual(result, [record]);
  assert.equal(mock.state.historyCalls, 1);
});

test("invalid history status denies read", async () => {
  const mock = createMock();

  await assert.rejects(
    mock.adapter.listHistory({
      ...input,
      status: "UNKNOWN"
    })
  );

  assert.equal(mock.state.historyCalls, 0);
});

test("invalid repository result fails closed", async () => {
  const mock = createMock({
    historyResult: { invalid: true }
  });

  await assert.rejects(
    mock.adapter.listHistory({
      ...input,
      status: "APPROVED"
    })
  );
});

test("oversized pending result fails closed", async () => {
  const mock = createMock({
    pendingResult: Array(101).fill({})
  });

  await assert.rejects(
    mock.adapter.listPending(input)
  );

  assert.equal(mock.state.releases, 1);
});