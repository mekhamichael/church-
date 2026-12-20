export const Avatar = ({ p, n, l }) =>
  p && /^data:image\//.test(p)
    ? <img className={'av' + (l ? ' l' : '')} src={p} alt="" />
    : <div className={'av' + (l ? ' l' : '')}>{(n || '؟').trim().charAt(0)}</div>;

export const Sel = ({ label, v, o, on, ...r }) => (
  <div>
    {label && <label>{label}</label>}
    <select value={v} onChange={(e) => on(e.target.value)} {...r}>
      {o.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
    </select>
  </div>
);

export const Empty = ({ children }) => <div className="card empty">{children}</div>;

export const Tbl = ({ head, rows }) =>
  rows.length ? (
    <div className="tw"><table>
      <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j === 1 ? 'n' : undefined}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  ) : <div className="empty">لا توجد بيانات في هذا الاختيار.</div>;
