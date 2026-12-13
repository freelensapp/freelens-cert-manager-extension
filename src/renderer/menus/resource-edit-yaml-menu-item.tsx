/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { type Common, Renderer } from "@freelensapp/extensions";
import { dump, load } from "js-yaml";
import { useAccessReview } from "../hooks/use-access-review";
import { yamlEditorStore } from "../stores/yaml-editor-store";
import { editYamlReview } from "./access-reviews";

interface Props<K extends Renderer.K8sApi.KubeObject> extends Common.Types.KubeObjectMenuItemProps<K> {
  api: Renderer.K8sApi.KubeApi<K>;
}

function toEditYaml(obj: Renderer.K8sApi.KubeObject): string {
  const metadata = { ...obj.metadata };
  delete metadata.managedFields;
  return dump(
    {
      apiVersion: obj.apiVersion,
      kind: obj.kind,
      metadata,
      spec: obj.spec,
    },
    { lineWidth: -1 },
  );
}

export function ResourceEditYamlMenuItem<K extends Renderer.K8sApi.KubeObject>({ object, api, toolbar }: Props<K>) {
  const decision = useAccessReview(editYamlReview(object));

  if (decision === "denied") return null;

  function open() {
    yamlEditorStore.open(`Edit ${object.getName()}`, toEditYaml(object), async (yamlStr) => {
      const data = load(yamlStr) as Record<string, unknown>;
      await api.update(
        { name: object.getName(), namespace: object.getNs() ?? "" },
        data as Parameters<typeof api.update>[1],
      );
    });
  }

  return (
    <Renderer.Component.MenuItem onClick={open}>
      <Renderer.Component.Icon material="code" interactive={toolbar} title="Edit YAML" />
      <span className="title">Edit YAML</span>
    </Renderer.Component.MenuItem>
  );
}
