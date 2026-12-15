import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEmail, fromHeader, isEmail, replySubject, textToHtml, threadingHeaders, withFooter } from "./compose.ts";

test("reply subject gets one Re:", () => {
  assert.equal(replySubject("Partnership"), "Re: Partnership");
  assert.equal(replySubject("RE: Partnership"), "RE: Partnership");
});

test("footer is just the mailing address, when there is one", () => {
  const out = withFooter("Hi there\n\n", "1 Main St");
  assert.equal(out, "Hi there\n\n--\n1 Main St");
  assert.equal(withFooter("Hi\n", undefined), "Hi", "no address: no footer at all");
  assert.equal(withFooter("Hi", "  "), "Hi");
});

test("compose text becomes escaped HTML", () => {
  assert.equal(textToHtml("Hi <b>you</b>\nline 2\n\nNext"), "<p>Hi &lt;b&gt;you&lt;/b&gt;<br>line 2</p>\n<p>Next</p>");
});

test("textarea CRLF still splits paragraphs", () => {
  assert.equal(textToHtml("a\r\n\r\nb\r\nc"), "<p>a</p>\n<p>b<br>c</p>");
});

test("threading headers", () => {
  assert.deepEqual(threadingHeaders([], "<me@x>"), { "Message-ID": "<me@x>" });
  assert.deepEqual(threadingHeaders(["<a@x>", "", '<bad"@x>', "<b@x>"], "<me@x>"), {
    "Message-ID": "<me@x>", "In-Reply-To": "<b@x>", References: "<a@x> <b@x>",
  });
});

test("email check", () => {
  assert.equal(isEmail("maria@riverside-library.org"), true);
  assert.equal(isEmail("o'brien@x.org"), true);
  for (const bad of ["Maria <m@x.org>", "nope", "a,b@c.com", "x@y.com,", "x@y.com.", 'a"b@c.com', "a;b@c.com"]) assert.equal(isEmail(bad), false, bad);
});

test("every email gets the sender's signature and no STOP line", () => {
  const { text, html } = buildEmail({ body: "Hi there", senderName: "Pat <Lee>", assetBase: "https://app.example" });
  assert.equal(text, "Hi there\n\nPat <Lee>\nThe TechShare Project\ntechshareproject.org");
  assert.match(html, /^<p>Hi there<\/p>/);
  assert.match(html, /Pat &lt;Lee&gt;/, "name is escaped");
  assert.ok(!html.includes("Pat <Lee>"));
  assert.match(html, /src="https:\/\/app.example\/email\/logo.png"/);
  assert.match(html, /instagram.com\/techshareproject/);
  assert.ok(!/STOP/.test(text + html));
  assert.match(buildEmail({ body: "Hi", senderName: "P", mailingAddress: "PO Box 1", assetBase: "x" }).html, /PO Box 1/);
});

test("From: a member's address carries their name, quoted; the shared one the org's", () => {
  assert.equal(fromHeader("james@x.org", "James Hou", false), '"James Hou, TechShare" <james@x.org>');
  assert.equal(fromHeader("james@x.org", 'Ja"mes\\', false), '"James, TechShare" <james@x.org>');
  assert.equal(fromHeader("outreach@x.org", "James Hou", true), "The TechShare Project <outreach@x.org>");
});
