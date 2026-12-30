import { localEngine as e } from "@embedpdf/engine/portable";
import { r as o } from "./chunks/surface-CLA4Tlrt.js";
import { E as a } from "./chunks/surface-CLA4Tlrt.js";
import { ActionsToken as p } from "@embedpdf/plugin-actions";
import { AnnotationToken as s } from "@embedpdf/plugin-annotation";
import { CommandsToken as T } from "@embedpdf/plugin-commands";
import { DocumentsToken as k, clientSync as d, serverSync as l } from "@embedpdf/core";
import { E, a as S, b as y, c as g, d as h, e as b, I, f as A, i as C } from "./chunks/init-AprdfuJS.js";
import { FormToken as L } from "@embedpdf/plugin-form";
import { I18nToken as v } from "@embedpdf/plugin-i18n";
import { InteractionToken as P } from "@embedpdf/plugin-interaction";
import { LinkToken as D } from "@embedpdf/plugin-link";
import { MeasurementToken as V } from "@embedpdf/plugin-measurement";
import { MetadataToken as U } from "@embedpdf/plugin-metadata";
import { PageEditToken as q } from "@embedpdf/plugin-page-edit";
import { RedactionToken as G } from "@embedpdf/plugin-redaction";
import { RenderToken as J } from "@embedpdf/plugin-render";
import { SearchToken as O } from "@embedpdf/plugin-search";
import { SelectionToken as W } from "@embedpdf/plugin-selection";
import { ShellToken as Y } from "@embedpdf/plugin-shell";
import { SignatureToken as _, combineTrust as $, createTestCertificateAuthority as ee, createTestSigner as oe, createTestTimestampAuthority as re, httpRevocationSource as te, httpTimestampAuthority as ne, indexedDbKeyStore as me, memoryKeyStore as ae, personalSigner as ie, remoteSigner as pe, trustedCertificates as fe, webCryptoSigner as se } from "@embedpdf/plugin-signature";
import { StageToken as Te } from "@embedpdf/plugin-stage";
import { StampToken as ke } from "@embedpdf/plugin-stamp";
import { browserPrinter as le, openExternalUri as ue, pickFile as Ee, saveFile as Se } from "@embedpdf/web";
import { createLayout as ge } from "@embedpdf/core-ui";
o(e);
export {
  p as ActionsToken,
  s as AnnotationToken,
  T as CommandsToken,
  k as DocumentsToken,
  E as EmbedPdfViewerElement,
  S as EpdfButtonElement,
  y as EpdfIconElement,
  g as EpdfMenuElement,
  h as EpdfMenuItemElement,
  L as FormToken,
  v as I18nToken,
  P as InteractionToken,
  D as LinkToken,
  V as MeasurementToken,
  U as MetadataToken,
  q as PageEditToken,
  G as RedactionToken,
  J as RenderToken,
  O as SearchToken,
  W as SelectionToken,
  Y as ShellToken,
  _ as SignatureToken,
  Te as StageToken,
  ke as StampToken,
  le as browserPrinter,
  d as clientSync,
  $ as combineTrust,
  ge as createLayout,
  ee as createTestCertificateAuthority,
  oe as createTestSigner,
  re as createTestTimestampAuthority,
  a as default,
  b as defaultCommands,
  I as defaultIcons,
  A as defaultLayout,
  te as httpRevocationSource,
  ne as httpTimestampAuthority,
  me as indexedDbKeyStore,
  C as initViewer,
  ae as memoryKeyStore,
  ue as openExternalUri,
  ie as personalSigner,
  Ee as pickFile,
  pe as remoteSigner,
  Se as saveFile,
  l as serverSync,
  fe as trustedCertificates,
  se as webCryptoSigner
};
//# sourceMappingURL=portable.js.map
