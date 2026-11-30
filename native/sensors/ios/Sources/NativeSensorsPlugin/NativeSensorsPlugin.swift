import Foundation
import Capacitor
import CoreLocation
import CoreMotion

/// The compass heading and the barometer for the web app (src/lib/native/sensors.ts).
/// Readings go straight to the page as events; nothing is stored or sent anywhere.
///
/// - "heading": CoreLocation's heading. True north when iOS knows where the phone is, else magnetic north,
///   as Safari's webkitCompassHeading gives. `accuracy` is in degrees and negative when the compass is uncalibrated,
///   the same meaning as Safari's webkitCompassAccuracy, so src/lib/compass/heading.ts treats both alike.
///   Needs no permission prompt.
/// - "altitude": CMAltimeter's relative altitude in metres since startAltitude, and the pressure in kPa.
///   Needs NSMotionUsageDescription in Info.plist; iOS asks on the first start.
@objc(NativeSensorsPlugin)
public class NativeSensorsPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "NativeSensorsPlugin"
    public let jsName = "NativeSensors"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startHeading", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopHeading", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startAltitude", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopAltitude", returnType: CAPPluginReturnPromise)
    ]

    private var headingManager: CLLocationManager?
    private var altimeter: CMAltimeter?

    @objc func available(_ call: CAPPluginCall) {
        call.resolve([
            "heading": CLLocationManager.headingAvailable(),
            "altitude": CMAltimeter.isRelativeAltitudeAvailable()
        ])
    }

    @objc func startHeading(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard CLLocationManager.headingAvailable() else {
                call.reject("This phone has no compass", "UNAVAILABLE")
                return
            }
            if self.headingManager == nil {
                let manager = CLLocationManager()
                manager.delegate = self
                manager.headingFilter = 1
                // The web app assumes portrait, as it does on the website.
                manager.headingOrientation = .portrait
                self.headingManager = manager
            }
            self.headingManager?.startUpdatingHeading()
            call.resolve()
        }
    }

    @objc func stopHeading(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.headingManager?.stopUpdatingHeading()
            call.resolve()
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateHeading newHeading: CLHeading) {
        let trueHeading = newHeading.trueHeading
        notifyListeners("heading", data: [
            "heading": trueHeading >= 0 ? trueHeading : newHeading.magneticHeading,
            "trueNorth": trueHeading >= 0,
            "accuracy": newHeading.headingAccuracy,
            "time": Int(newHeading.timestamp.timeIntervalSince1970 * 1000)
        ])
    }

    /// The app shows its own figure-8 hint (src/lib/compass/heading.ts), so iOS's full-screen one stays away.
    public func locationManagerShouldDisplayHeadingCalibration(_ manager: CLLocationManager) -> Bool {
        return false
    }

    @objc func startAltitude(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard CMAltimeter.isRelativeAltitudeAvailable() else {
                call.reject("This phone has no barometer", "UNAVAILABLE")
                return
            }
            let altimeter = self.altimeter ?? CMAltimeter()
            self.altimeter = altimeter
            altimeter.stopRelativeAltitudeUpdates()
            altimeter.startRelativeAltitudeUpdates(to: OperationQueue.main) { [weak self] data, error in
                if let error = error {
                    self?.notifyListeners("altitudeError", data: ["message": error.localizedDescription])
                    return
                }
                guard let data = data else { return }
                self?.notifyListeners("altitude", data: [
                    "relativeAltitude": data.relativeAltitude.doubleValue,
                    "pressure": data.pressure.doubleValue,
                    "time": Int(Date().timeIntervalSince1970 * 1000)
                ])
            }
            call.resolve()
        }
    }

    @objc func stopAltitude(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.altimeter?.stopRelativeAltitudeUpdates()
            call.resolve()
        }
    }
}
