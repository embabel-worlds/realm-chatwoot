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
import reads from "../apis/chatwoot.json";
import writes from "../apis/chatwoot-writes.json";
import realmYaml from "../realm.yml?raw";
import apis from "../apis/apis.yml?raw";
import types from "../types/chatwoot.yml?raw";
import producers from "../producers/chatwoot.yml?raw";
import handlersSource from "../wasm/handlers.ts?raw";
import commandsSource from "../wasm/commands.ts?raw";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const operationsOf = (spec: Json): Record<string, Json> => Object.fromEntries(
  Object.values(spec.paths as Record<string, Record<string, Json>>).flatMap((path) => Object.values(path)).filter((o) => o.operationId).map((o) => [o.operationId, o]),
);
const operations = operationsOf(writes);
const [[apiName, api]] = Object.entries(realm.apis);
const [entry] = parse(apis);
const effectOf = (id: string) => operations[id]["x-embabel-effect"];
const declaringAnEffect = () => Object.keys(operations).filter(effectOf);
/** Every method in the source, and whether `@Reads()` stands before it. */
const methods = Object.fromEntries(
  [...(commandsSource + handlersSource).matchAll(/^( {2}@Reads\(\)\n)? {2}async (\w+)\(/gm)].map(([, reads, name]) => [name, Boolean(reads)]),
);

describe("realm.ts", () => {
  // Beside a realm.ts the host reads none of this from realm.yml.
  it("says what realm.yml says, and beside it only the API", () => {
    const { apis: _, ...metadata } = realm;
    expect(metadata).toEqual(parse(realmYaml));
  });

  it("puts each class on a type types/chatwoot.yml declares", () => {
    const declared = parse(types).map((type: Json) => type.name);
    expect(Object.keys(handlers)).toEqual(["ChatwootConversation"]);
    expect(declared).toEqual(expect.arrayContaining(Object.keys(handlers)));
  });

  it("declares the writes under a name that is not the realm's own, which its methods could not call", () => {
    expect(realm.apis).toEqual({
      chatwootcases: {
        url: "apis/chatwoot-writes.json", type: entry.type, auth: entry.auth, tokenEnv: entry["token-env"],
        operationIds: ["chatwootConversationShow"], writeOperationIds: ["chatwootMessageCreate", "chatwootConversationAssign"],
      },
    });
    expect(apiName).not.toBe(realm.name);
    expect([...api.operationIds, ...api.writeOperationIds].sort()).toEqual(Object.keys(operations).sort());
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

  it("call the operations realm.ts declares, under its name", () => {
    const called = [...commandsSource.matchAll(/\)\.(chatwoot\w+)\(/g)].map(([, id]) => id);
    expect([...new Set(called)].sort()).toEqual(declaringAnEffect().sort());
    expect(commandsSource).toContain(`}).${apiName};`);
  });
});

describe("the two API documents", () => {
  // An operation in both would leave the host unable to tell which one a producer means, and it refuses the @Reads() methods.
  it("share no operation, and the producers call only those of apis/chatwoot.json", () => {
    const read = Object.keys(operationsOf(reads));
    expect(read.filter((id) => id in operations)).toEqual([]);
    expect(read).toEqual(expect.arrayContaining(parse(producers).map((producer: Json) => producer.operation)));
  });

  it("name the same Chatwoot", () => {
    expect(writes.servers).toEqual(reads.servers);
  });
});

describe("apis/apis.yml", () => {
  // A POST not listed counts as a write, and the host refuses a @Reads() method whose producer writes.
  it("lists every operation, and as a POST that only reads just the search the @Reads() methods use", () => {
    expect(entry["write-operation-ids"]).toEqual(["chatwootContactsFilter"]);
    expect([...entry["operation-ids"], ...entry["write-operation-ids"]].sort()).toEqual(Object.keys(operationsOf(reads)).sort());
  });
});

describe("apis/chatwoot-writes.json", () => {
  // The owner's decision (#30): every message asks, a private note included; assigning does not.
  it("asks the owner every time before a message, and only then", () => {
    expect(declaringAnEffect().filter((id) => effectOf(id).approval === "always" || effectOf(id).confirm)).toEqual(["chatwootMessageCreate"]);
  });

  // What the host refuses in a document its methods' operations come from; one refusal stops the reads too.
  it("is in the form the host lets a method call", () => {
    const { ChatwootAccessToken: key } = writes.components.securitySchemes;
    expect(key.name).toMatch(/^[A-Za-z][A-Za-z0-9-]*$/);
    // The same header as the reads send, spelled with hyphens: a server hands both on as one name.
    expect(key.name.toLowerCase().replaceAll("-", "_")).toBe(reads.components.securitySchemes.ChatwootAccessToken.name);
    for (const id of api.writeOperationIds) expect(Object.keys(operations[id].requestBody)).toEqual(["content"]);
  });

  // Left out, `private` would be a reply: Chatwoot's own default is false.
  it("requires a message to say whether it is private", () => {
    expect(operations.chatwootMessageCreate.requestBody.content["application/json"].schema.required).toEqual(["content", "message_type", "private"]);
  });

  it("says what each write changes, and that a message may reach the customer", () => {
    const system = { system: "Chatwoot", subject: { name: "support conversation", key: "conversation_id" } };
    expect(Object.fromEntries(declaringAnEffect().map((id) => [id, effectOf(id)]))).toEqual({
      chatwootMessageCreate: {
        ...system,
        approval: "always",
        writes: "add a message to a conversation",
        reversible: "a private note can be deleted; a reply already delivered cannot be recalled",
        idempotencyKey: ["conversation_id", "content", "private"],
        sensitive: "unless it says private true, the customer receives it",
      },
      chatwootConversationAssign: {
        ...system,
        writes: "assign a conversation, replacing whoever had it",
        reversible: "yes: assign it back",
        idempotencyKey: ["conversation_id", "assignee_id", "team_id"],
      },
    });
  });
});
