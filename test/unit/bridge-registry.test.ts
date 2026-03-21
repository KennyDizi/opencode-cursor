import { describe, expect, test } from "bun:test";
import { BridgeRegistry, type ActiveBridge } from "../../src/bridge-manager.js";

function createMockBridge(): ActiveBridge {
  return {
    bridge: {
      proc: {} as ReturnType<typeof Bun.spawn>,
      write: () => {},
      end: () => {},
      onData: () => {},
      onClose: () => {},
      get alive() {
        return true;
      },
    },
    heartbeatTimer: {} as NodeJS.Timeout,
    blobStore: new Map(),
    mcpTools: [],
    pendingExecs: [],
  };
}

describe("BridgeRegistry", () => {
  test("starts empty", () => {
    const registry = new BridgeRegistry();
    expect(registry.size).toBe(0);
  });

  test("set and get roundtrips", () => {
    const registry = new BridgeRegistry();
    const bridge = createMockBridge();
    registry.set("key1", bridge);
    expect(registry.get("key1")).toBe(bridge);
  });

  test("get returns undefined for missing key", () => {
    const registry = new BridgeRegistry();
    expect(registry.get("nonexistent")).toBeUndefined();
  });

  test("has returns true for existing key", () => {
    const registry = new BridgeRegistry();
    const bridge = createMockBridge();
    registry.set("key1", bridge);
    expect(registry.has("key1")).toBe(true);
  });

  test("has returns false for missing key", () => {
    const registry = new BridgeRegistry();
    expect(registry.has("nonexistent")).toBe(false);
  });

  test("delete removes the entry", () => {
    const registry = new BridgeRegistry();
    const bridge = createMockBridge();
    registry.set("key1", bridge);
    expect(registry.delete("key1")).toBe(true);
    expect(registry.has("key1")).toBe(false);
    expect(registry.size).toBe(0);
  });

  test("delete returns false for missing key", () => {
    const registry = new BridgeRegistry();
    expect(registry.delete("nonexistent")).toBe(false);
  });

  test("clear removes all entries", () => {
    const registry = new BridgeRegistry();
    registry.set("key1", createMockBridge());
    registry.set("key2", createMockBridge());
    registry.set("key3", createMockBridge());
    expect(registry.size).toBe(3);
    registry.clear();
    expect(registry.size).toBe(0);
  });

  test("values yields all entries", () => {
    const registry = new BridgeRegistry();
    const bridge1 = createMockBridge();
    const bridge2 = createMockBridge();
    registry.set("key1", bridge1);
    registry.set("key2", bridge2);
    const values = Array.from(registry.values());
    expect(values).toContain(bridge1);
    expect(values).toContain(bridge2);
    expect(values).toHaveLength(2);
  });

  test("overwrites existing key", () => {
    const registry = new BridgeRegistry();
    const bridge1 = createMockBridge();
    const bridge2 = createMockBridge();
    registry.set("key1", bridge1);
    registry.set("key1", bridge2);
    expect(registry.get("key1")).toBe(bridge2);
    expect(registry.size).toBe(1);
  });
});
