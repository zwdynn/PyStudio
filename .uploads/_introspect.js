var out = [];
function methods(name) {
    try {
        var c = Java.type(name);
        out.push("=== " + name);
        var ms = c.class.getMethods();
        for (var i = 0; i < ms.length; i++) {
            var s = ms[i].toString();
            if (s.indexOf("getPorts") >= 0 || s.indexOf("createAttributeSet") >= 0 ||
                s.indexOf("getOffsetBounds") >= 0 || s.indexOf("createComponent") >= 0 ||
                s.indexOf("getAttributeSet") >= 0 || s.indexOf("setValue") >= 0 ||
                s.indexOf("getOffset") >= 0) {
                out.push("  " + s);
            }
        }
    } catch (e) { out.push("ERR " + name + ": " + e); }
}
methods('com.cburch.logisim.std.wiring.Splitter');
methods('com.cburch.logisim.std.arith.Adder');
methods('com.cburch.logisim.instance.InstanceFactory');
methods('com.cburch.logisim.instance.Port');
methods('com.cburch.logisim.instance.StdAttr');
print(out.join("\n"));
