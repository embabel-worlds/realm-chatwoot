/*
 * Chatwoot, with methods on its types.
 *
 * Everything this realm declares is still in realm.yml and its folders; this file adds only what
 * realm.yml cannot say: that the classes in wasm/handlers.ts are its types, so a support case found
 * by a query can be asked about itself. The metadata below is realm.yml's, word for word, because
 * beside a realm.ts the host reads it from here and not from realm.yml. tests/realm.test.ts holds
 * the two to each other.
 */
import { defineRealm } from "@embabel/realm-types";

export default defineRealm({
  name: "chatwoot",
  description:
    "Chatwoot, the open source customer support inbox, through its OWN application API — never the database; a company is asked for by its whole name, and a similar name is a different company. A conversation is a SupportCase and a message a SupportMessage of the business vocabulary (realm-business-vocabulary, installed first), so a question asked about support cases is answered here without naming Chatwoot. Every type is virtual: nothing is mirrored, and a change made in Chatwoot's own UI is what the next query sees.",
  version: "0.4.0",
  requires: { "business-vocabulary": "0.1.5" },
  maturity: "experimental",
  author: "Rod Johnson",
  category: "customers",
  tags: ["integrations", "support"],
  host: "wasm",
});
