This example creates nodes by dragging them from a palette onto the flow, with [`@vflow/drag-drop`](/packages/drag-drop). A node dropped on the group becomes its child. The toolbar of a child detaches it, and a node dragged over the group gets a button that attaches it.

This implementation uses:

- `vxDraggable` and `vxDropzone` to drag a new node and to place it, with `vxDropParent` to accept it into a group
- `getIntersectingNodes()` to find the group under a node after it was moved
- `reparentNodes()` to move a node into a group or out of it

{{ NgDocActions.demoPane("DragAndDropNodesDemoComponent") }}
