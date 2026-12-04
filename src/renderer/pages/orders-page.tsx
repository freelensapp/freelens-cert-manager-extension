/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { Order, type OrderApi } from "../../common/api";
import { acmeStateLabel, getOrderSpec, getOrderStatus } from "../../common/api/accessors";
import { YamlEditorDialogHost } from "../components/yaml-editor-dialog-host";
import { orderSearch, orderSort, searchFields } from "./list-filters";
import { NotInstalled } from "./not-installed";

export const OrdersPage = observer(function OrdersPage() {
  let store: ReturnType<typeof Order.getStore<Order>>;
  try {
    store = Order.getStore<Order>();
  } catch {
    return <NotInstalled resource="Order" />;
  }

  return (
    <>
      <Renderer.Component.KubeObjectListLayout<Order, OrderApi>
        store={store}
        isConfigurable
        tableId="cert-manager-orders"
        className="OrdersPage"
        searchFilters={[(order) => searchFields(order, orderSearch(order))]}
        sortingCallbacks={orderSort}
        renderTableHeader={[
          { title: "Name", className: "name", id: "name", sortBy: "name", resizable: true },
          { title: "Namespace", className: "namespace", id: "namespace", sortBy: "namespace", resizable: true },
          { title: "State", className: "state", id: "state", sortBy: "state", resizable: true },
          { title: "Issuer", className: "issuer", id: "issuer", sortBy: "issuer", resizable: true },
          { title: "DNS Names", className: "dns", id: "dns", sortBy: "dns", resizable: true },
        ]}
        renderTableContents={(order) => {
          const spec = getOrderSpec(order);
          const status = getOrderStatus(order);
          const issuerRef = spec.issuerRef;
          const dnsNames = spec.dnsNames ?? [];
          return [
            order.getName(),
            order.getNs(),
            acmeStateLabel(status.state),
            issuerRef ? `${issuerRef.kind}/${issuerRef.name}` : "-",
            dnsNames.length > 0 ? dnsNames.join(", ") : "-",
          ];
        }}
      />
      <YamlEditorDialogHost />
    </>
  );
});
