import { describe, expect, it } from "vitest";
import { explainError, contractInterface } from "../src/lib/contract";
import { eth } from "../src/lib/format";

describe("explainError", () => {
  it("decodes our custom errors into friendly messages", () => {
    const data = contractInterface.encodeErrorResult("DeadlinePassed", [1n]);
    expect(explainError({ data })).toBe("The deadline for this task has passed, so submissions are closed.");
    expect(explainError({ info: { error: { data: contractInterface.encodeErrorResult("ZeroReward", []) } } })).toBe("Enter a reward greater than 0.");
  });
  it("detects a wallet rejection", () => {
    expect(explainError({ code: "ACTION_REJECTED" })).toBe("You rejected the request in your wallet.");
    expect(explainError({ code: 4001 })).toBe("You rejected the request in your wallet.");
  });
  it("falls back to the RPC message", () => {
    expect(explainError({ shortMessage: "network error" })).toBe("network error");
  });
});

describe("eth", () => {
  it("formats wei strings exactly", () => {
    expect(eth("10000000000000000")).toBe("0.01 ETH");
    expect(eth("123456789012345678901")).toBe("123.456789012345678901 ETH");
  });
});
