import { i as e } from "./chunks/init-AprdfuJS.js";
import { E as a, a as i, b as p, c as f, d as s, e as x, I as T, f as c } from "./chunks/init-AprdfuJS.js";
import { ActionsToken as k } from "@embedpdf/plugin-actions";
import { AnnotationToken as l } from "@embedpdf/plugin-annotation";
import { CommandsToken as E } from "@embedpdf/plugin-commands";
import { DocumentsToken as b, clientSync as g, serverSync as h } from "@embedpdf/core";
import { FormToken as A } from "@embedpdf/plugin-form";
import { I18nToken as w } from "@embedpdf/plugin-i18n";
import { InteractionToken as M } from "@embedpdf/plugin-interaction";
import { LinkToken as v } from "@embedpdf/plugin-link";
import { MeasurementToken as L } from "@embedpdf/plugin-measurement";
import { MetadataToken as K } from "@embedpdf/plugin-metadata";
import { PageEditToken as B } from "@embedpdf/plugin-page-edit";
import { RedactionToken as j } from "@embedpdf/plugin-redaction";
import { RenderToken as z } from "@embedpdf/plugin-render";
import { SearchToken as H } from "@embedpdf/plugin-search";
import { SelectionToken as N } from "@embedpdf/plugin-selection";
import { ShellToken as Q } from "@embedpdf/plugin-shell";
import { SignatureToken as X, combineTrust as Y, createTestCertificateAuthority as Z, createTestSigner as _, createTestTimestampAuthority as $, httpRevocationSource as ee, httpTimestampAuthority as oe, indexedDbKeyStore as te, memoryKeyStore as re, personalSigner as ne, remoteSigner as me, trustedCertificates as ae, webCryptoSigner as ie } from "@embedpdf/plugin-signature";
import { StageToken as fe } from "@embedpdf/plugin-stage";
import { StampToken as xe } from "@embedpdf/plugin-stamp";
import { browserPrinter as ce, openExternalUri as de, pickFile as ke, saveFile as ue } from "@embedpdf/web";
import { createLayout as Se } from "@embedpdf/core-ui";
const o = e, r = { init: o };
export {
  k as ActionsToken,
  l as AnnotationToken,
  E as CommandsToken,
  b as DocumentsToken,
  a as EmbedPdfViewerElement,
  i as EpdfButtonElement,
  p as EpdfIconElement,
  f as EpdfMenuElement,
  s as EpdfMenuItemElement,
  A as FormToken,
  w as I18nToken,
  M as InteractionToken,
  v as LinkToken,
  L as MeasurementToken,
  K as MetadataToken,
  B as PageEditToken,
  j as RedactionToken,
  z as RenderToken,
  H as SearchToken,
  N as SelectionToken,
  Q as ShellToken,
  X as SignatureToken,
  fe as StageToken,
  xe as StampToken,
  ce as browserPrinter,
  g as clientSync,
  Y as combineTrust,
  Se as createLayout,
  Z as createTestCertificateAuthority,
  _ as createTestSigner,
  $ as createTestTimestampAuthority,
  r as default,
  x as defaultCommands,
  T as defaultIcons,
  c as defaultLayout,
  ee as httpRevocationSource,
  oe as httpTimestampAuthority,
  te as indexedDbKeyStore,
  e as initViewer,
  re as memoryKeyStore,
  de as openExternalUri,
  ne as personalSigner,
  ke as pickFile,
  me as remoteSigner,
  ue as saveFile,
  h as serverSync,
  ae as trustedCertificates,
  ie as webCryptoSigner
};
//# sourceMappingURL=core.js.map
