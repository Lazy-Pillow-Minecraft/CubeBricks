// Shared helpers emitted with translated expressions. This is plain Java math
// and host bindings; it does not parse or interpret Molang source.
export const molangJavaRuntime = `
    public interface Environment {
        double get(String name);
        default boolean has(String name) { return true; }
        default double call(String name, Object... arguments) { return get(name); }
        default double[] array(String name) { return new double[0]; }
    }

    public static final class Context {
        public final Environment environment;
        public final java.util.Map<String, Double> variables = new java.util.HashMap<>();
        private final java.util.Map<String, Double> temporaries = new java.util.HashMap<>();
        public double time, lifeTime, deltaTime;
        private int flow, operations;
        private double result;
        public Context(Environment environment) { this.environment = java.util.Objects.requireNonNull(environment); }
        private void tick() { if (++operations > 32768) throw new IllegalStateException("Animation expression operation limit exceeded"); }
        private boolean has(String name) { return variables.containsKey(name) || temporaries.containsKey(name) || environment.has(name); }
        private double read(String name, double u, double self) {
            switch (name) {
                case "this": return self;
                case "query.anim_time": return time;
                case "query.key_frame_lerp_time": return u;
                case "query.life_time": return lifeTime;
                case "query.delta_time": return deltaTime;
                default:
                    if (name.startsWith("temp.")) return temporaries.getOrDefault(name, 0.0);
                    return variables.containsKey(name) ? variables.get(name) : environment.get(name);
            }
        }
        private double write(String name, double value) {
            (name.startsWith("temp.") ? temporaries : variables).put(name, value); return value;
        }
        private double signal(int flow, double value) { this.flow = flow; return this.result = value; }
        private double array(String name, double index) {
            double[] data = environment.array(name); return data.length == 0 ? 0 : data[(int)(Math.max(0, index) % data.length)];
        }
        private double array(String name, double index, double value) {
            double[] data = environment.array(name); if (data.length > 0) data[(int)(Math.max(0, index) % data.length)] = value; return value;
        }
    }
    private static boolean truth(double value) { return value != 0 && !Double.isNaN(value); }
    private static void discard(double value) {}
    private static double clamp(double value, double low, double high) { return Math.max(low, Math.min(high, value)); }
    private static double sin(double degrees) {
        if (degrees % 90 != 0) return Math.sin(Math.toRadians(degrees));
        int quadrant = (int)((degrees / 90 % 4 + 4) % 4); return quadrant == 1 ? 1 : quadrant == 3 ? -1 : 0;
    }
    private static double cos(double degrees) {
        if (degrees % 90 != 0) return Math.cos(Math.toRadians(degrees));
        int quadrant = (int)((degrees / 90 % 4 + 4) % 4); return quadrant == 0 ? 1 : quadrant == 2 ? -1 : 0;
    }
    private static double math(String name, double[] a) {
        double x = a.length > 0 ? a[0] : 0, y = a.length > 1 ? a[1] : 0, z = a.length > 2 ? a[2] : 0;
        switch (name) {
            case "abs": return Math.abs(x);
            case "acos": return Math.toDegrees(Math.acos(x));
            case "asin": return Math.toDegrees(Math.asin(x));
            case "atan": return Math.toDegrees(Math.atan(x));
            case "atan2": return Math.toDegrees(Math.atan2(x, y));
            case "sin": return sin(x);
            case "cos": return cos(x);
            case "ceil": return Math.ceil(x);
            case "floor": return Math.floor(x);
            case "round": return Math.floor(x + .5);
            case "trunc": return x < 0 ? Math.ceil(x) : Math.floor(x);
            case "clamp": return clamp(x, y, z);
            case "sqrt": return Math.sqrt(x);
            case "pow": return Math.pow(x, y);
            case "exp": return Math.exp(x);
            case "ln": return Math.log(x);
            case "max": return Math.max(x, y);
            case "min": return Math.min(x, y);
            case "mod": return x % y;
            case "pi": return Math.PI;
            case "hermite_blend": return x * x * (3 - 2 * x);
            case "lerp": return x + (y - x) * clamp(z, 0, 1);
            case "lerp_rotate": return x + (((y - x) % 360 + 540) % 360 - 180) * clamp(z, 0, 1);
            case "inverse_lerp": return x == y ? 0 : (z - x) / (y - x);
            case "min_angle": return ((x % 360 + 540) % 360) - 180;
            case "random": return x + Math.random() * (y - x);
            case "random_integer": return Math.floor(x + Math.random() * (y - x + 1));
            case "die_roll": case "die_roll_integer": {
                if (!Double.isFinite(x) || x > 1024) throw new IllegalArgumentException("Animation roll limit exceeded");
                double value = 0;
                for (int i = 0; i < (int)x; i++) value += name.equals("die_roll") ? y + Math.random() * (z - y) : Math.floor(y + Math.random() * (z - y + 1));
                return value;
            }
            default: throw new IllegalArgumentException("Unsupported animation math function: " + name);
        }
    }
`;
