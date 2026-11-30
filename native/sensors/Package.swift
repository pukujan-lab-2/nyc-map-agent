// swift-tools-version: 5.9
import PackageDescription

// The package and product names must match what `cap sync` writes into ios/App/CapApp-SPM/Package.swift,
// which it derives from the npm name @nyc-map/native-sensors.
let package = Package(
    name: "NycMapNativeSensors",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "NycMapNativeSensors", targets: ["NativeSensorsPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", "8.0.0"..<"9.0.0")
    ],
    targets: [
        .target(
            name: "NativeSensorsPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/NativeSensorsPlugin"
        )
    ]
)
