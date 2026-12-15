var createScene = async function () {
    const B = BABYLON;
    const root = typeof relayRoot === "string" ? relayRoot : "https://cedricguillemet.github.io/experiment/scenebuild/";
    const scene = new B.Scene(engine);
    scene.useRightHandedSystem = true;
    scene.collisionsEnabled = true;
    const response = await fetch(root + "Siphon.json");
    if (!response.ok) throw Error("Siphon.json: " + response.status);
    const { spawn, target, boxes, lights } = await response.json();
    const camera = new B.FreeCamera("Pilot", B.Vector3.FromArray(spawn), scene);
    camera.minZ = 0.04;
    camera.maxZ = 110;
    camera.fov = 1.18;
    camera.setTarget(B.Vector3.FromArray(target));
    camera.inputs.removeByType("FreeCameraKeyboardMoveInput");
    camera.inertia = 0;
    const fill = new B.HemisphericLight("Fill", B.Vector3.Up(), scene);
    fill.diffuse.set(.68, .8, 1);
    fill.groundColor.set(.28, .32, .45);
    fill.intensity = .55;
    const points = lights.map(([x,y,z,r,g,b,range,intensity], i) => {
        const light = new B.PointLight("Pool " + i, new B.Vector3(x,y,z), scene);
        light.diffuse.set(r,g,b);
        light.specular.copyFrom(light.diffuse);
        light.range = range;
        light.intensity = intensity;
        return light;
    });
    const cluster = new B.ClusteredLightContainer("Siphon", points, scene);
    if (!cluster.isSupported) throw Error("Clustered lighting requires a compatible GPU and WebGL 2.");
    await B.ImportMeshAsync(root + "Siphon.glb", scene);
    scene.clearColor = new B.Color4(.012,.021,.03,1);
    for (const [x,y,z,width,height,depth,angle] of boxes) {
        const box = B.MeshBuilder.CreateBox("Hull", {width,height,depth}, scene);
        box.position.set(x,y,z);
        box.rotation.x = angle;
        box.isVisible = box.isPickable = false;
        box.checkCollisions = true;
        box.freezeWorldMatrix();
    }
    const body = new B.Mesh("Walker", scene);
    body.position.copyFrom(camera.position);
    body.ellipsoid.set(.36,.85,.36);
    body.ellipsoidOffset.y = -.78;
    const keys = new Set();
    scene.onKeyboardObservable.add(({type,event}) => {
        if (type === B.KeyboardEventTypes.KEYDOWN) keys.add(event.code);
        else keys.delete(event.code);
    });
    const surface = engine.getRenderingCanvas();
    camera.attachControl(surface,true);
    const lock = () => surface.requestPointerLock();
    const clear = () => keys.clear();
    surface.addEventListener("click",lock);
    window.addEventListener("blur",clear);
    document.addEventListener("pointerlockchange",clear);
    scene.onDisposeObservable.add(() => {
        surface.removeEventListener("click",lock);
        window.removeEventListener("blur",clear);
        document.removeEventListener("pointerlockchange",clear);
    });
    const step = 1/60, move = new B.Vector3();
    let elapsed = 0, vy = 0, grounded = false;
    scene.onBeforeRenderObservable.add(() => {
        elapsed += Math.min(engine.getDeltaTime()/1000,.25);
        const f = Number(keys.has("KeyW")) - Number(keys.has("KeyS"));
        const r = Number(keys.has("KeyD")) - Number(keys.has("KeyA"));
        const s = Math.sin(camera.rotation.y), c = Math.cos(camera.rotation.y);
        move.set(r*c-f*s,0,-f*c-r*s).normalize().scaleInPlace(6*step);
        while (elapsed >= step) {
            elapsed -= step;
            if (!f && !r && grounded) continue;
            vy -= 20*step;
            move.y = vy*step;
            const oldY = body.position.y;
            body.computeWorldMatrix(true);
            body.moveWithCollisions(move);
            if (body.position.y < .98) {
                body.position.copyFromFloats(...spawn);
                camera.position.copyFrom(body.position);
                camera.setTarget(B.Vector3.FromArray(target));
                vy = 0;
                grounded = false;
                clear();
                break;
            }
            grounded = body.position.y > oldY + move.y + .0001;
            if (grounded) vy = 0;
        }
        camera.position.copyFrom(body.position);
    });
    return scene;
};
