/*
 * Chatwoot, with methods on its types.
 *
 * Everything this realm declares is still in realm.yml and its folders; this file adds only what
 * realm.yml cannot say: that the classes in wasm/handlers.ts are its types, so a support case found
 * by a query can be asked about itself. The metadata below is realm.yml's, word for word, because a
 * realm.ts is what the host reads it from.
 */
import { defineRealm } from "@embabel/realm-types";

export default defineRealm({
  name: "chatwoot",
  description:
    "Chatwoot, the open source customer support inbox, through its OWN application API — never the database. A conversation is a SupportCase and a message a SupportMessage of the business vocabulary (realm-business-vocabulary, installed first), so a question asked about support cases is answered here without naming Chatwoot. Every type is virtual: nothing is mirrored, and a change made in Chatwoot's own UI is what the next query sees.",
  version: "0.2.2",
  maturity: "experimental",
  author: "Rod Johnson",
  category: "customers",
  tags: ["integrations", "support"],
  host: "wasm",
});
