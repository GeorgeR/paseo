import type * as PluginUI from "@getpaseo/plugin/client/ui";
import type * as Host from "@/components/draggable-list";

// Load the gesture implementation when the plugin renders its UI.
export function DraggableList<T>(props: PluginUI.DraggableListProps<T>) {
  const { DraggableList: HostList } = require("../../components/draggable-list") as typeof Host;
  return <HostList {...props} useDragHandle />;
}

export function DraggableListHandle(props: PluginUI.DraggableListHandleProps) {
  const { DraggableListHandle: HostHandle } =
    require("../../components/draggable-list") as typeof Host;
  return <HostHandle {...props} />;
}
