import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// Registers licences for third-party code bundled as assets rather than as
/// Dart packages, so they appear on the Settings → About → Open-source
/// licences page (Flutter's [LicensePage]) alongside every package licence.
///
/// Pannellum 2.5.6 (MIT) powers the 360° viewer (`assets/web/pannellum/`);
/// the MIT licence requires its notice to ship with the app.
void registerBundledLicenses() {
  LicenseRegistry.addLicense(() async* {
    final text = await rootBundle.loadString('assets/web/pannellum/LICENSE');
    yield LicenseEntryWithLineBreaks(const ['Pannellum'], text);
  });
}
