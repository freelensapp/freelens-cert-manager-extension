import "reflect-metadata";

/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 */

import { Renderer } from "@freelensapp/extensions";
import { Certificate, CertificateRequest, Challenge, ClusterIssuer, Issuer, Order } from "../common/api";
import {
  withDetailsErrorBoundary,
  withMenuItemErrorBoundary,
  withPageErrorBoundary,
} from "./components/error-boundary";
import {
  IconCertificate,
  IconCertificateRequest,
  IconCertManager,
  IconChallenge,
  IconClusterIssuer,
  IconIssuer,
  IconOrder,
} from "./components/icons";
import { CertificateDetails } from "./details/certificate-details";
import { CertificateRequestDetails } from "./details/certificate-request-details";
import { ChallengeDetails } from "./details/challenge-details";
import { ClusterIssuerDetails } from "./details/cluster-issuer-details";
import { IssuerDetails } from "./details/issuer-details";
import { OrderDetails } from "./details/order-details";
import { CertificateDeleteCascadeMenuItem } from "./menus/certificate-delete-cascade-menu-item";
import { CertificateEditMenuItem } from "./menus/certificate-edit-menu-item";
import { CertificateForceRenewMenuItem } from "./menus/certificate-force-renew-menu-item";
import { CertificateRequestApproveMenuItem } from "./menus/certificate-request-approve-menu-item";
import { CertificateRequestDenyMenuItem } from "./menus/certificate-request-deny-menu-item";
import { CertificateRequestEditMenuItem } from "./menus/certificate-request-edit-menu-item";
import { ChallengeDeleteStuckMenuItem } from "./menus/challenge-delete-stuck-menu-item";
import { ChallengeEditMenuItem } from "./menus/challenge-edit-menu-item";
import { ClusterIssuerEditMenuItem } from "./menus/cluster-issuer-edit-menu-item";
import { IssuerEditMenuItem } from "./menus/issuer-edit-menu-item";
import { OrderDeleteStuckMenuItem } from "./menus/order-delete-stuck-menu-item";
import { OrderEditMenuItem } from "./menus/order-edit-menu-item";
import { CertificateRequestsPage } from "./pages/certificate-requests-page";
import { CertificatesPage } from "./pages/certificates-page";
import { ChallengesPage } from "./pages/challenges-page";
import { ClusterIssuersPage } from "./pages/cluster-issuers-page";
import { IssuersPage } from "./pages/issuers-page";
import { OrdersPage } from "./pages/orders-page";

export default class CertManagerRenderer extends Renderer.LensExtension {
  customResources = [Certificate, CertificateRequest, Issuer, ClusterIssuer, Order, Challenge];

  kubeObjectDetailItems: Renderer.LensExtension["kubeObjectDetailItems"] = [
    Renderer.K8sApi.detailsFor(Certificate, {
      priority: 10,
      Details: CertificateDetails,
    }),
    Renderer.K8sApi.detailsFor(CertificateRequest, {
      priority: 10,
      Details: CertificateRequestDetails,
    }),
    Renderer.K8sApi.detailsFor(Issuer, {
      priority: 10,
      Details: IssuerDetails,
    }),
    Renderer.K8sApi.detailsFor(ClusterIssuer, {
      priority: 10,
      Details: ClusterIssuerDetails,
    }),
    Renderer.K8sApi.detailsFor(Order, {
      priority: 10,
      Details: OrderDetails,
    }),
    Renderer.K8sApi.detailsFor(Challenge, {
      priority: 10,
      Details: ChallengeDetails,
    }),
  ].map((registration) => withDetailsErrorBoundary(this, registration));

  clusterPages: Renderer.LensExtension["clusterPages"] = [
    {
      id: "cert-manager-certificates",
      components: {
        Page: () => <CertificatesPage />,
      },
    },
    {
      id: "cert-manager-issuers",
      components: {
        Page: () => <IssuersPage />,
      },
    },
    {
      id: "cert-manager-cluster-issuers",
      components: {
        Page: () => <ClusterIssuersPage />,
      },
    },
    {
      id: "cert-manager-certificate-requests",
      components: {
        Page: () => <CertificateRequestsPage />,
      },
    },
    {
      id: "cert-manager-orders",
      components: {
        Page: () => <OrdersPage />,
      },
    },
    {
      id: "cert-manager-challenges",
      components: {
        Page: () => <ChallengesPage />,
      },
    },
  ].map((registration) => withPageErrorBoundary(this, registration));

  kubeObjectMenuItems: Renderer.LensExtension["kubeObjectMenuItems"] = [
    Renderer.K8sApi.menuItemFor(Certificate, {
      MenuItem: CertificateForceRenewMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(Certificate, {
      MenuItem: CertificateDeleteCascadeMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(Certificate, {
      MenuItem: CertificateEditMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(Issuer, {
      MenuItem: IssuerEditMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(ClusterIssuer, {
      MenuItem: ClusterIssuerEditMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(CertificateRequest, {
      MenuItem: CertificateRequestApproveMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(CertificateRequest, {
      MenuItem: CertificateRequestDenyMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(CertificateRequest, {
      MenuItem: CertificateRequestEditMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(Order, {
      MenuItem: OrderEditMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(Order, {
      MenuItem: OrderDeleteStuckMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(Challenge, {
      MenuItem: ChallengeEditMenuItem,
    }),
    Renderer.K8sApi.menuItemFor(Challenge, {
      MenuItem: ChallengeDeleteStuckMenuItem,
    }),
  ].map((registration) => withMenuItemErrorBoundary(this, registration));

  clusterPageMenus = [
    {
      id: "cert-manager",
      title: "Cert Manager",
      components: {
        Icon: () => <IconCertManager />,
      },
    },
    {
      id: "cert-manager-certificates",
      parentId: "cert-manager",
      title: Certificate.crd.title,
      target: { pageId: "cert-manager-certificates" },
      components: {
        Icon: () => <IconCertificate />,
      },
    },
    {
      id: "cert-manager-issuers",
      parentId: "cert-manager",
      title: Issuer.crd.title,
      target: { pageId: "cert-manager-issuers" },
      components: {
        Icon: () => <IconIssuer />,
      },
    },
    {
      id: "cert-manager-cluster-issuers",
      parentId: "cert-manager",
      title: ClusterIssuer.crd.title,
      target: { pageId: "cert-manager-cluster-issuers" },
      components: {
        Icon: () => <IconClusterIssuer />,
      },
    },
    {
      id: "cert-manager-certificate-requests",
      parentId: "cert-manager",
      title: CertificateRequest.crd.title,
      target: { pageId: "cert-manager-certificate-requests" },
      components: {
        Icon: () => <IconCertificateRequest />,
      },
    },
    {
      id: "cert-manager-orders",
      parentId: "cert-manager",
      title: Order.crd.title,
      target: { pageId: "cert-manager-orders" },
      components: {
        Icon: () => <IconOrder />,
      },
    },
    {
      id: "cert-manager-challenges",
      parentId: "cert-manager",
      title: Challenge.crd.title,
      target: { pageId: "cert-manager-challenges" },
      components: {
        Icon: () => <IconChallenge />,
      },
    },
  ];
}
