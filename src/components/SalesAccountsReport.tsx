import {inr} from "../utils/indianCurrency";
import type {buildDayBusinessReview} from "../utils/dayBusinessReview";

type Accounts = ReturnType<typeof buildDayBusinessReview>["salesAccounts"];

export function salesAccountRows({goods,cyber}: Accounts) {
  return [["Product sales",goods], ["Cybercafe / Xerox",cyber]] as const;
}

export function SalesAccountsReport({accounts}: {accounts:Accounts}) {
  return <section className="card" aria-label="Separate sales accounts">
    <h3>Product sales and Cybercafe</h3>
    <div className="table-wrap"><table>
      <thead><tr><th scope="col">Account</th><th scope="col">Bills</th><th scope="col">Sales</th><th scope="col">Recorded cost</th><th scope="col">Gross margin</th></tr></thead>
      <tbody>{salesAccountRows(accounts).map(([label, row]) => <tr key={label}>
        <th scope="row">{label}</th><td>{row.entries}</td><td>{inr(row.sales)}</td><td>{inr(row.cost)}</td><td>{inr(row.margin)}</td>
      </tr>)}</tbody>
    </table></div>
    {accounts.goods.tax > 0 && <p className="hint">Product margin deducts {inr(accounts.goods.tax)} in recorded sales tax.</p>}
    {accounts.cyber.missingCost > 0 && <p className="hint">{accounts.cyber.missingCost} Cybercafe entries still need a cost.</p>}
    {accounts.otherPosSales !== 0 && <p className="hint">Other counter services recorded {inr(accounts.otherPosSales)} during this period.</p>}
  </section>;
}
