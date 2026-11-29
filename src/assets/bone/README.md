# Bone helper and joint editor

`body.obj` and `joint.obj` are unchanged copies of the user's `bone.obj` and
`bone球關節.obj`. Coordinates, normals and proportions are retained. The body
extends along positive Y. Its actual end-face centres are `[0,-1,0]` and
`[0,6.801178,0]`; Blender's object origin is not used as a connection point.
Two instances of the same joint mesh are centred at these ends. Both joints
use 0.75 times the original size; their centres and the body remain unchanged.

The OBJ material-library references are ignored. CB draws the mesh with the
theme's highlight colour and normal face lighting. It remains a static editor
helper, without skinning or bindings to model geometry. Each element stores a
tree of joints; forked segments share one joint and remain one element.

Open `examples/bone-preview.cbmodel` to inspect it. The project stores a `bone`
element; actual OBJ vertices remain in the application's asset directory. Bone
helpers are excluded from model/texture exports and surface picking.

Animation-capable formats expose a Bone Rendering dropdown beside the viewport
render-mode control. Its default is normal scene depth testing; On Top and
Behind use an independent colour/depth layer to preserve the bone's own surface
occlusion. The choice belongs to the open project tab. Unsupported formats hide
the control and omit bone rendering and bounds without deleting stored helpers.

Opening a bone-only project leaves selection empty; mixed projects initially
select the first editable element. Cached locked-hover redraws preserve the bone
underlay or replay its overlay as needed. Project switches release helper buffers only after
detaching their vertex attributes, so compositing never uses deleted buffers.

The canvas does not preserve its drawing buffer. A normal-depth hover redraw
therefore replays cached model batches with colour writes disabled before
drawing helpers, rather than relying on depth left over from presentation.

The Add Bone button sits between Locator and Group. Hierarchy rows use the
standard selection, flags, context menus and drag behavior. Clipboard copies
remap all joint identities and parent links.

Select the element in the scene hierarchy, then enter Bone Editing in Object
Properties. Ball joints can be selected in the viewport and translated using
the standard Move tool, including its plane handles, or rotated with the shared
Rotate gizmo. Euler and pose axes, angle snapping and continuous wrap tracking
follow the regular tool; descendants rotate about the selected joint. Right-click empty space to
extend the selected joint immediately, without a menu. Immediately
after creation, pressing X/Y/Z projects the new endpoint onto that source joint's
axis; consecutive presses cycle world, parent-group and element coordinates.
Other actions cancel this opportunity. Other scene geometry is faded as one
composited layer at 65% alpha. Normal-depth helpers draw into the base image before reference colour.
Their depth clips reference fragments behind them; reference fragments in
front blend with the bone using their texture alpha and the layer opacity.
Translucent surface passes also draw normal bones before their sorted faces.
Cached hover restores the same base image and reference layer, preserving
this ordering without rebuilding geometry.
Double-clicking empty space finishes editing; right-clicking a joint opens
its deletion menu. Removing one joint reconnects its children and preserves
all retained transforms; removing the last joint deletes the element.

Selection uses the same vertex highlight flag as Cube surfaces. Body creases
and ball silhouettes are outlined for a selected element; editing transfers
that effect to one joint. Bone draws always request face shading without
changing the viewport's global shade preference. Joint properties edit local
position and rotation; rotation transforms descendants and their orientations
around the selected joint, preserving parents and siblings. Counts and an empty
modifier slot remain available on the Bone inspector.

Selected balls also have a passive accent-colour SVG ring. It shares the
rotation envelope's tangent-sphere projection; a screen-space contour offset
keeps the inner gap at 10px and a non-scaling stroke keeps its width at 3px.
