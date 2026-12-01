// Turning class lists into student accounts: finding the columns, cleaning phones and codes, and deciding for every
// line whether it makes a new account, completes an existing one or cannot be used. Pure functions (no database), safe
// to import from client components.
import { classLevelsFor, isMajor, MAJORS } from "@/lib/student-info";
import { ROLE_LABEL } from "@/lib/roles";
import type { Role } from "@prisma/client";

/** Roles of the court booking service: a student can hold them on a staff-type account made before the import. */
const COURT_ROLES: string[] = ["UNION", "CLUB_CAPTAIN", "COURT_MANAGER"];

/** Vietnamese text without marks, lower case, single spaces: for matching headers and names. */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export type Field = "code" | "name" | "familyName" | "givenName" | "phone" | "className" | "major";

export const FIELD_LABEL: Record<Field, string> = {
  code: "Mã sinh viên",
  name: "Họ và tên",
  familyName: "Họ đệm",
  givenName: "Tên",
  phone: "Số điện thoại",
  className: "Lớp",
  major: "Ngành",
};

/** Which column (from 0) holds each field. */
export type Columns = Partial<Record<Field, number>>;

function fieldOfHeader(header: string): Field | null {
  const h = fold(header).replace(/[().:*]/g, "").trim();
  if (!h) return null;
  if (/(^| )(msv|mssv|ma sv|ma sinh vien|ma so sv|ma so sinh vien|ma hoc vien)( |$)/.test(h)) return "code";
  if (/(dien thoai|sdt|so dt|phone|di dong)/.test(h)) return "phone";
  if (/^(ho va ten|ho ten|ho va ten sinh vien|ho ten sinh vien|ten sinh vien|ho va ten sv)$/.test(h)) return "name";
  if (/^(ho|ho dem|ho lot|ho va dem|ho va ten dem|ho ten dem)$/.test(h)) return "familyName";
  if (h === "ten") return "givenName";
  if (/^(lop|ten lop|ma lop|lop hoc)( |$)/.test(h)) return "className";
  if (/(^| )(nganh|chuyen nganh)( |$)/.test(h)) return "major";
  return null;
}

/**
 * Finds the header line of a class list (titles often sit above it) and what each column holds. `header` is the line's
 * number from 0, or -1 when none is recognised.
 */
export function guessColumns(rows: string[][]): { header: number; columns: Columns } {
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const columns: Columns = {};
    rows[r].forEach((cell, c) => {
      const field = fieldOfHeader(cell ?? "");
      if (field && columns[field] === undefined) columns[field] = c;
    });
    const hasName = columns.name !== undefined || columns.givenName !== undefined || columns.familyName !== undefined;
    if (hasName && (columns.code !== undefined || columns.phone !== undefined)) {
      // "Họ và tên" written once over two columns: the family name, then the given name in the unnamed column.
      const at = columns.name;
      if (at !== undefined && !(rows[r][at + 1] ?? "").trim() && !Object.values(columns).includes(at + 1)) {
        const next = rows.slice(r + 1, r + 12).map((row) => (row[at + 1] ?? "").trim());
        const words = next.filter((v) => v && /^\p{L}+$/u.test(v));
        if (words.length > 0 && words.length >= next.filter(Boolean).length * 0.8) {
          delete columns.name;
          columns.familyName = at;
          columns.givenName = at + 1;
        }
      }
      return { header: r, columns };
    }
  }
  return { header: -1, columns: {} };
}

/** A phone number as it is stored: digits only, starting with 0. "" when there is none or it makes no sense. */
export function cleanPhone(raw: string) {
  const first = raw.split(/[/;,]| - /)[0] ?? "";
  let digits = first.replace(/[^0-9+]/g, "");
  if (digits.startsWith("+84")) digits = "0" + digits.slice(3);
  digits = digits.replace(/\+/g, "");
  if (digits.startsWith("84") && digits.length === 11) digits = "0" + digits.slice(2);
  // Excel drops the leading 0 of a number typed as a number.
  if (digits.length === 9 && !digits.startsWith("0")) digits = "0" + digits;
  return /^0[0-9]{8,14}$/.test(digits) ? digits : "";
}

export const cleanCode = (raw: string) => raw.replace(/\s+/g, "").toUpperCase();
export const CODE_RE = /^[A-Z0-9._/-]{3,30}$/;

/** The website's name for a major written any usual way; "" when it is not one of them. */
export function matchMajor(raw: string) {
  const t = fold(raw);
  if (!t) return "";
  const found = MAJORS.find((m) => fold(m) === t);
  if (found) return found;
  if (/(y khoa|bac si|bsyk|(^| )yk)/.test(t)) return MAJORS[1];
  if (/(hinh anh|ktha)/.test(t)) return MAJORS[0];
  if (/(dieu duong|cndd)/.test(t)) return MAJORS[2];
  if (/(xet nghiem|xnyh)/.test(t)) return MAJORS[3];
  if (/(phuc hoi|phcn)/.test(t)) return MAJORS[4];
  return "";
}

/** A name written in capitals ("LÊ VĂN BẰNG") as "Lê Văn Bằng"; other names stay as typed. */
export function tidyName(raw: string) {
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name !== name.toLocaleUpperCase("vi")) return name;
  return name
    .toLocaleLowerCase("vi")
    .replace(/(^|[\s-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase("vi"));
}

/** The year (Y1 to Y6) written in a class name such as "Y2B" or "YK Y3"; "" when there is none. */
export function matchYear(raw: string) {
  const m = /y\s*([1-6])(?![0-9])/i.exec(raw);
  return m ? `Y${m[1]}` : "";
}

export type ImportRow = {
  /** Where the line came from, shown in the report, e.g. "Y1A dòng 5". */
  source: string;
  name: string;
  code: string;
  phone: string;
  major: string;
  /** The class as written in the list. */
  className: string;
  /** Study year (Y1-Y6) chosen for the whole list, used when the class name does not say it. */
  year?: string;
  /** A "vừa làm vừa học" class: the student may order meals online. */
  online?: boolean;
};

/** Does this text (a class name, a "Hệ đào tạo" cell, a sheet title) say work-and-study? */
export const isWorkStudy = (text: string) => /(vua lam vua hoc|vua hoc vua lam|vlvh|vhvl)/.test(fold(text));

export type ExistingUser = {
  id: string;
  name: string;
  phone: string;
  staffCode: string | null;
  role: string;
  extraRoles?: string[];
  isOfficer?: boolean;
  orderCode: number | null;
  major: string | null;
  className: string | null;
  classCode: string | null;
  selfOrder?: boolean;
};

export type Changes = {
  selfOrder?: boolean;
  name?: string;
  /** A court booking account that turns out to be a student: it becomes one and keeps its court roles. */
  role?: "STUDENT";
  extraRoles?: Role[];
  phone?: string;
  staffCode?: string;
  major?: string;
  className?: string;
  classCode?: string;
  orderCode?: number;
};

export type PlannedRow = {
  source: string;
  name: string;
  code: string;
  phone: string;
  orderCode: number | null;
  /** The account already in the system this line belongs to, and what it was recognised by. */
  userId?: string;
  matchedBy?: "phone" | "code";
} & (
  | { action: "create"; create: { name: string; phone: string; staffCode: string | null; major: string | null; className: string | null; classCode: string | null; orderCode: number; selfOrder?: boolean }; note: string }
  | { action: "update"; id: string; changes: Changes; note: string }
  | { action: "same"; note: string }
  | { action: "error"; note: string }
);

/**
 * Decides what to do with every line, in the order of the file. Accounts are recognised by phone number first (also
 * one stored without its leading 0 or with +84), and only when no account has the number, by student code. An account
 * found takes the name written in the list and is otherwise only completed (missing code, phone, major, class and canteen code are filled in; nothing that is there changes,
 * nor does the password). New accounts and accounts without a canteen code get the next codes in file order.
 */
export function planImport(rows: ImportRow[], existing: ExistingUser[], firstOrderCode: number): PlannedRow[] {
  type Entry = ExistingUser & { fromFile?: string };
  const byPhone = new Map<string, Entry>();
  const byCode = new Map<string, Entry>();
  /** Numbers two accounts share once written the same way. */
  const shared = new Map<string, string[]>();
  for (const u of existing) {
    byPhone.set(u.phone.toUpperCase(), u);
    if (u.staffCode) byCode.set(u.staffCode.toUpperCase(), u);
  }
  for (const u of existing) {
    // A number saved in another form ("912345678", "+84912345678") is the same number.
    const normal = u.phone === u.staffCode ? "" : cleanPhone(u.phone);
    if (!normal || normal === u.phone) continue;
    const other = byPhone.get(normal);
    if (other) shared.set(normal, [...(shared.get(normal) ?? [other.name]), u.name]);
    else byPhone.set(normal, u);
  }
  // Both columns are logins, so a value is taken when it is anyone's phone or code.
  const owner = (value: string) => byPhone.get(value) ?? byCode.get(value);
  let next = firstOrderCode;
  const done = new Set<string>();

  return rows.map((row): PlannedRow => {
    const name = tidyName(row.name);
    const code = cleanCode(row.code);
    const phone = cleanPhone(row.phone);
    const base = { source: row.source, name, code, phone, orderCode: null as number | null };
    const fail = (note: string): PlannedRow => ({ ...base, action: "error", note });

    if (!name) return fail("Thiếu họ tên.");
    if (row.phone.trim() && !phone) return fail(`Số điện thoại "${row.phone.trim()}" không hợp lệ.`);
    if (code && !CODE_RE.test(code)) return fail(`Mã sinh viên "${row.code.trim()}" không hợp lệ.`);
    if (!code && !phone) return fail("Thiếu cả mã sinh viên và số điện thoại.");

    // The phone number decides; the student code is only looked at when no account has the number.
    const hitPhone = phone ? owner(phone) : undefined;
    const hitCode = code ? owner(code) : undefined;
    const target = hitPhone ?? hitCode;
    const major = matchMajor(row.major);
    const year = matchYear(row.className) || row.year || "";
    const classCode = row.className.replace(/\s+/g, " ").trim().slice(0, 50);

    if (!target) {
      const login = phone || code;
      const create = {
        name,
        phone: login,
        staffCode: code || null,
        major: major || null,
        className: major && year && classLevelsFor(major).includes(year) ? year : null,
        classCode: classCode || null,
        ...(row.online ? { selfOrder: true } : {}),
        orderCode: next++,
      };
      const entry: Entry = { id: "", role: "STUDENT", ...create, fromFile: row.source };
      byPhone.set(login, entry);
      if (code) byCode.set(code, entry);
      return { ...base, orderCode: create.orderCode, action: "create", create, note: phone ? "" : "Chưa có số điện thoại, đăng nhập bằng mã sinh viên." };
    }

    if (target.fromFile) return fail(`Trùng số điện thoại hoặc mã với ${target.fromFile} trong file.`);
    // An account that only has court booking roles, under the same name, is this student: it becomes a student
    // account and keeps those roles. Any other staff or officer account is left alone.
    const roles = [target.role, ...(target.extraRoles ?? [])];
    const becomesStudent =
      target.role !== "STUDENT" && !target.isOfficer && roles.every((r) => COURT_ROLES.includes(r)) && fold(target.name) === fold(name);
    if (target.role !== "STUDENT" && !becomesStudent) {
      return fail(`Số điện thoại hoặc mã đang thuộc tài khoản nhân viên/cán bộ "${target.name}".`);
    }
    if (done.has(target.id)) return fail("Người này đã có ở một dòng phía trên trong file.");
    done.add(target.id);

    const codeElsewhere = hitCode && hitCode !== target ? hitCode : null;
    const otherCode = code && target.staffCode && target.staffCode.toUpperCase() !== code ? target.staffCode : null;

    const changes: Changes = {};
    const renamed = target.name.normalize("NFC") !== name;
    if (renamed) changes.name = name;
    if (becomesStudent) {
      changes.role = "STUDENT";
      changes.extraRoles = Array.from(new Set(roles)) as Role[];
    }
    if (code && !target.staffCode && !codeElsewhere) changes.staffCode = code;
    // A phone column holding the student code is only a stand-in for a missing number.
    if (phone && phone !== target.phone && !!target.staffCode && target.phone === target.staffCode) changes.phone = phone;
    if (major && !target.major) changes.major = major;
    const majorNow = target.major ?? changes.major ?? null;
    if (year && !target.className && majorNow && isMajor(majorNow) && classLevelsFor(majorNow).includes(year)) changes.className = year;
    if (classCode && !target.classCode) changes.classCode = classCode;
    if (row.online && !target.selfOrder) changes.selfOrder = true;
    if (target.orderCode == null) changes.orderCode = next++;
    if (changes.staffCode) byCode.set(changes.staffCode, target);
    if (changes.phone) byPhone.set(changes.phone, target);

    const notes: string[] = [];
    if (renamed) notes.push(`Đổi tên theo danh sách (trước là "${target.name}").`);
    if (becomesStudent) {
      notes.push(`Chuyển thành tài khoản sinh viên, giữ vai trò đặt sân: ${changes.extraRoles!.map((r) => ROLE_LABEL[r]).join(", ")}.`);
    }
    if (codeElsewhere) notes.push(`Mã sinh viên ${code} đang thuộc tài khoản "${codeElsewhere.name}" nên không gán.`);
    else if (otherCode) notes.push(`Giữ mã sinh viên đang có: ${otherCode}.`);
    if (phone && phone !== target.phone && !changes.phone) {
      notes.push(
        hitPhone && cleanPhone(target.phone) === phone
          ? `Số trong hệ thống đang lưu là "${target.phone}" (đăng nhập bằng đúng dạng đó).`
          : `Giữ số điện thoại đang dùng: ${target.phone}.`,
      );
    }
    if (shared.has(phone)) notes.push(`Có nhiều tài khoản cùng số này: ${shared.get(phone)!.join(", ")}.`);
    const out = {
      ...base,
      orderCode: changes.orderCode ?? target.orderCode,
      userId: target.id,
      matchedBy: hitPhone ? ("phone" as const) : ("code" as const),
      note: notes.join(" "),
    };
    if (Object.keys(changes).length === 0) return { ...out, action: "same" };
    return { ...out, action: "update", id: target.id, changes };
  });
}
