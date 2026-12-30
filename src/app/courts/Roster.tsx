export type Person = { userId: string; name: string; code: string; classCode: string | null; phone: string | null; owner: boolean; plays: boolean };

/** The registration table of one session: the representative first, then the others playing. */
export default function Roster({ people }: { people: Person[] }) {
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-slate-400">
        <tr>
          <th className="py-1 pr-2 font-medium">Họ và tên</th>
          <th className="py-1 pr-2 font-medium">Lớp</th>
          <th className="py-1 pr-2 font-medium">Mã SV</th>
          <th className="py-1 font-medium">SĐT</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {people.map((p) => (
          <tr key={p.userId}>
            <td className="py-1 pr-2">
              {p.name}
              {p.owner && <span className="block text-[10px] font-semibold text-red-700">Đại diện{p.plays ? "" : " (đánh sân kia)"}</span>}
            </td>
            <td className="py-1 pr-2">{p.classCode ?? "—"}</td>
            <td className="py-1 pr-2 whitespace-nowrap tabular-nums">{p.code}</td>
            <td className="py-1">{p.phone ? <a href={`tel:${p.phone}`}>{p.phone}</a> : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
