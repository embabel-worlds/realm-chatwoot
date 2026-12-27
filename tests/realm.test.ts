/**
 * Holds the realm's declarations to each other: realm.ts to realm.yml, the methods to the types they
 * belong to, and the writes to what they say they change. The host reads each of these from a
 * different file, so a change made in one alone would only show in an installed realm.
 */
/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import realm from "../realm";
import * as handlers from "../wasm/handlers";
import spec from "../apis/chatwoot.json";
import realmYaml from "../realm.yml?raw";
import apis from "../apis/apis.yml?raw";
import types from "../types/chatwoot.yml?raw";
import producers from "../producers/chatwoot.yml?raw";
import handlersSource from "../wasm/handlers.ts?raw";
import commandsSource from "../wasm/commands.ts?raw";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const operations: Record<string, Json> = Object.fromEntries(
  Object.values(spec.paths as Record<string, Record<string, Json>>).flatMap((path) => Object.values(path)).filter((o) => o.operationId).map((o) => [o.operationId, o]),
);
/** Every method in the source, and whether `@Reads()` stands before it. */
const methods = Object.fromEntries(
  [...(commandsSource + handlersSource).matchAll(/^( {2}@Reads\(\)\n)? {2}async (\w+)\(/gm)].map(([, reads, name]) => [name, Boolean(reads)]),
);

describe("realm.ts", () => {
  // Beside a realm.ts the host reads none of this from realm.yml.
  it("says what realm.yml says", () => {
    expect(realm).toEqual(parse(realmYaml));
  });

  it("puts each class on a type types/chatwoot.yml declares", () => {
    const declared = parse(types).map((type: Json) => type.name);
    expect(Object.keys(handlers)).toEqual(["ChatwootConversation"]);
    expect(declared).toEqual(expect.arrayContaining(Object.keys(handlers)));
  });
});

describe("the methods", () => {
  it("are these, and the ones that only read are declared so", () => {
    expect(methods).toEqual({
      neighbors: true, awaitingReply: true, accountOpenCases: true,
      assign: false, unassign: false, addNote: false, reply: false,
    });
    for (const name of Object.keys(methods)) expect(typeof (handlers.ChatwootConversation.prototype as Json)[name]).toBe("function");
  });

  it("call operations apis/chatwoot.json defines, as do the producers", () => {
    const called = [...commandsSource.matchAll(/\)\.(chatwoot\w+)\(/g)].map(([, id]) => id);
    const read = parse(producers).map((producer: Json) => producer.operation);
    expect([...new Set(called)].sort()).toEqual(["chatwootConversationAssign", "chatwootMessageCreate"]);
    expect(Object.keys(operations)).toEqual(expect.arrayContaining([...called, ...read]));
  });
});

describe("apis/apis.yml", () => {
  // A POST not listed counts as a write, and the host refuses a @Reads() method whose producer writes.
  it("lists every operation, and as a POST that only reads just the search the @Reads() methods use", () => {
    const [entry] = parse(apis);
    const writes = Object.keys(operations).filter((id) => operations[id]["x-embabel-effect"]);
    expect([...entry["write-operation-ids"]].sort()).toEqual(["chatwootContactsFilter", ...writes].sort());
    expect([...entry["operation-ids"], ...entry["write-operation-ids"]].sort()).toEqual(Object.keys(operations).sort());
  });
});

describe("apis/chatwoot.json", () => {
  it("says what each write changes, and that a message may reach the customer", () => {
    const effects = Object.fromEntries(Object.entries(operations).filter(([, o]) => o["x-embabel-effect"]).map(([id, o]) => [id, o["x-embabel-effect"]]));
    expect(effects).toEqual({
      chatwootMessageCreate: {
        writes: "a message in a support conversation; when not private, a message delivered to the customer",
        reversible: "a private note can be deleted; a reply already delivered cannot be recalled",
        idempotencyKey: ["conversation_id", "content", "private"],
        sensitive: "unless private, the customer receives it",
      },
      chatwootConversationAssign: {
        writes: "who a conversation is assigned to, replacing the previous assignee",
        reversible: "yes: assign it back",
        idempotencyKey: ["conversation_id", "assignee_id", "team_id"],
      },
    });
  });
});
