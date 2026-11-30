package com.nycmap.sensors;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The compass heading and the barometer for the web app (src/lib/native/sensors.ts).
 * Readings go straight to the page as events; nothing is stored or sent anywhere. Neither sensor needs a permission.
 *
 * - "heading": the rotation vector sensor's azimuth, degrees clockwise from magnetic north, phone held in portrait.
 *   `accuracy` is the sensor's own estimate in degrees, or -1 while it reports itself unreliable (needs a figure 8),
 *   the same meaning iOS gives, so src/lib/compass/heading.ts treats both alike.
 * - "altitude": metres since startAltitude from the pressure sensor (standard atmosphere), and the pressure in kPa as iOS gives it.
 */
@CapacitorPlugin(name = "NativeSensors")
public class NativeSensorsPlugin extends Plugin {

    /** About twenty headings a second is plenty for an arrow. */
    private static final long HEADING_EVERY_MS = 50;

    private SensorManager sensors;
    private SensorEventListener headingListener;
    private SensorEventListener pressureListener;

    @Override
    public void load() {
        sensors = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
    }

    private Sensor sensor(int type) {
        return sensors == null ? null : sensors.getDefaultSensor(type);
    }

    @PluginMethod
    public void available(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("heading", sensor(Sensor.TYPE_ROTATION_VECTOR) != null);
        ret.put("altitude", sensor(Sensor.TYPE_PRESSURE) != null);
        call.resolve(ret);
    }

    @PluginMethod
    public void startHeading(PluginCall call) {
        Sensor rotation = sensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rotation == null) {
            call.reject("This phone has no compass", "UNAVAILABLE");
            return;
        }
        stopHeadingListener();
        final float[] matrix = new float[9];
        final float[] orientation = new float[3];
        headingListener = new SensorEventListener() {
            private long lastAt = 0;

            @Override
            public void onSensorChanged(SensorEvent event) {
                long now = System.currentTimeMillis();
                if (now - lastAt < HEADING_EVERY_MS) return;
                lastAt = now;
                SensorManager.getRotationMatrixFromVector(matrix, event.values);
                SensorManager.getOrientation(matrix, orientation);
                double heading = (Math.toDegrees(orientation[0]) + 360.0) % 360.0;
                JSObject data = new JSObject();
                data.put("heading", heading);
                data.put("trueNorth", false);
                data.put("accuracy", accuracyDeg(event));
                data.put("time", now);
                notifyListeners("heading", data);
            }

            @Override
            public void onAccuracyChanged(Sensor s, int accuracy) {}
        };
        sensors.registerListener(headingListener, rotation, SensorManager.SENSOR_DELAY_UI);
        call.resolve();
    }

    @PluginMethod
    public void stopHeading(PluginCall call) {
        stopHeadingListener();
        call.resolve();
    }

    /** The rotation vector's own heading error (radians, in values[4] on most phones), else a figure from its status. */
    private static double accuracyDeg(SensorEvent event) {
        if (event.accuracy == SensorManager.SENSOR_STATUS_UNRELIABLE) return -1;
        if (event.values.length > 4 && event.values[4] > 0) return Math.toDegrees(event.values[4]);
        switch (event.accuracy) {
            case SensorManager.SENSOR_STATUS_ACCURACY_HIGH:
                return 10;
            case SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM:
                return 20;
            case SensorManager.SENSOR_STATUS_ACCURACY_LOW:
                return 40;
            default:
                return -1;
        }
    }

    @PluginMethod
    public void startAltitude(PluginCall call) {
        Sensor pressure = sensor(Sensor.TYPE_PRESSURE);
        if (pressure == null) {
            call.reject("This phone has no barometer", "UNAVAILABLE");
            return;
        }
        stopPressureListener();
        pressureListener = new SensorEventListener() {
            private float base = Float.NaN;

            @Override
            public void onSensorChanged(SensorEvent event) {
                float hPa = event.values[0];
                if (Float.isNaN(base)) base = hPa;
                double metres = SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, hPa)
                    - SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, base);
                JSObject data = new JSObject();
                data.put("relativeAltitude", metres);
                data.put("pressure", hPa / 10.0);
                data.put("time", System.currentTimeMillis());
                notifyListeners("altitude", data);
            }

            @Override
            public void onAccuracyChanged(Sensor s, int accuracy) {}
        };
        sensors.registerListener(pressureListener, pressure, SensorManager.SENSOR_DELAY_NORMAL);
        call.resolve();
    }

    @PluginMethod
    public void stopAltitude(PluginCall call) {
        stopPressureListener();
        call.resolve();
    }

    private void stopHeadingListener() {
        if (headingListener != null && sensors != null) sensors.unregisterListener(headingListener);
        headingListener = null;
    }

    private void stopPressureListener() {
        if (pressureListener != null && sensors != null) sensors.unregisterListener(pressureListener);
        pressureListener = null;
    }

    @Override
    protected void handleOnDestroy() {
        stopHeadingListener();
        stopPressureListener();
    }
}
