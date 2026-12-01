// Reads class lists in the browser: an Excel file (.xlsx), a CSV file or cells pasted from Excel. An .xlsx file is a
// zip of XML files; the little that is needed is read here, so no library has to be installed.

export type Sheet = { name: string; rows: string[][] };

const decoder = new TextDecoder("utf-8");

async function inflate(data: Uint8Array) {
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files inside a zip, each readable as text. */
function unzip(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("File không phải Excel .xlsx (nếu là .xls cũ, hãy mở bằng Excel rồi lưu lại thành .xlsx).");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, () => Promise<string>>();
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    files.set(name, async () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      return decoder.decode(method === 0 ? data : await inflate(data));
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function unescapeXml(text: string) {
  return text.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e === "amp") return "&";
    if (e === "lt") return "<";
    if (e === "gt") return ">";
    if (e === "quot") return '"';
    if (e === "apos") return "'";
    return String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  });
}

/** The text of every <t> in a piece of XML (rich text is split into several), leaving out phonetic guides. */
function textOf(xml: string) {
  const plain = xml.replace(/<rPh[\s>][\s\S]*?<\/rPh>/g, "");
  return Array.from(plain.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g), (m) => unescapeXml(m[1])).join("");
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** "C12" is column 2 (counting from 0). */
function columnOf(ref: string) {
  let n = 0;
  for (const ch of ref.replace(/[0-9]/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** A number as a person would read it: long codes must not come out as 2.3E+9. */
function numberText(raw: string) {
  const n = Number(raw);
  return Number.isInteger(n) && Math.abs(n) < 1e18 ? n.toFixed(0) : raw;
}

function readCells(xml: string, shared: string[]) {
  const rows: string[][] = [];
  for (const row of xml.matchAll(/<row(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells: string[] = [];
    let next = 0;
    for (const cell of (row[1] ?? "").matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = cell[1] ?? "";
      const ref = attr(tag, "r");
      const col = ref ? columnOf(ref) : next;
      next = col + 1;
      const type = attr(tag, "t");
      const body = cell[2] ?? "";
      const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = "";
      if (type === "inlineStr") value = textOf(body);
      else if (raw !== undefined) {
        if (type === "s") value = shared[Number(raw)] ?? "";
        else if (type === "str" || type === "b" || type === "e") value = unescapeXml(raw);
        else value = numberText(raw);
      }
      while (cells.length < col) cells.push("");
      cells[col] = value.trim();
    }
    if (cells.some((c) => c !== "")) rows.push(cells);
  }
  return rows;
}

/** Every sheet of an .xlsx file, in the order of its tabs. */
export async function readXlsx(buffer: ArrayBuffer): Promise<Sheet[]> {
  const files = unzip(buffer);
  const read = async (name: string) => (await files.get(name)?.()) ?? "";
  const workbook = await read("xl/workbook.xml");
  if (!workbook) throw new Error("Không đọc được file Excel này.");
  const relations = await read("xl/_rels/workbook.xml.rels");
  const targets = new Map(
    Array.from(relations.matchAll(/<Relationship\s[^>]*>/g), (m) => [attr(m[0], "Id") ?? "", attr(m[0], "Target") ?? ""]),
  );
  const sharedXml = await read("xl/sharedStrings.xml");
  const shared = Array.from(sharedXml.matchAll(/<si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/si>)/g), (m) => textOf(m[1] ?? ""));

  const sheets: Sheet[] = [];
  for (const m of workbook.matchAll(/<sheet\s[^>]*>/g)) {
    if (attr(m[0], "state")) continue; // hidden tabs are left out
    const target = targets.get(attr(m[0], "r:id") ?? "") ?? "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    const rows = readCells(await read(path), shared);
    if (rows.length > 0) sheets.push({ name: unescapeXml(attr(m[0], "name") ?? "Sheet"), rows });
  }
  return sheets;
}

/** CSV text, or cells copied from Excel (tab separated). Quoted values may hold the separator or a line break. */
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.slice(0, clean.indexOf("\n") + 1 || clean.length);
  const separator = firstLine.includes("\t") ? "\t" : firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        value += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else value += ch;
    } else if (ch === '"' && value === "") quoted = true;
    else if (ch === separator) {
      row.push(value.trim());
      value = "";
    } else if (ch === "\n") {
      row.push(value.trim());
      rows.push(row);
      row = [];
      value = "";
    } else if (ch !== "\r") value += ch;
  }
  row.push(value.trim());
  rows.push(row);
  return rows.filter((r) => r.some((c) => c !== ""));
}
