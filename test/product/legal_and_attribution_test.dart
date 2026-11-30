import 'dart:convert';
import 'dart:io';

import 'package:campus_navigation/core/config/product_config.dart';
import 'package:flutter_test/flutter_test.dart';

/// Store-readiness basics (2026-11-30): the privacy policy and terms the app
/// links to, the map-credit switch, and the accuracy of the onboarding
/// privacy statement.
void main() {
  test(
    'links the ecosystem privacy policy (Campus Navigation section) and terms',
    () {
      expect(ProductConfig.isPrivacyPolicyPublished, isTrue);
      expect(
        ProductConfig.privacyPolicyUrl,
        'https://www.syllabus-sync.app/privacy#campus-navigation',
      );
      expect(ProductConfig.termsUrl, 'https://www.syllabus-sync.app/terms');
    },
  );

  test(
    'campus map credit stays hidden until the wording is supplied at build time',
    () {
      // Default test builds pass no --dart-define, so the credit is off.
      expect(ProductConfig.campusMapAttribution, isEmpty);
    },
  );

  test(
    'onboarding privacy text does not claim location never leaves the device',
    () {
      final en =
          jsonDecode(File('lib/app/l10n/app_en.arb').readAsStringSync())
              as Map<String, dynamic>;
      final body = en['onboardingPrivacyBody'] as String;
      expect(body, isNot(contains('entirely on your device')));
      expect(body, contains('routing and transport services'));
    },
  );

  test('OpenStreetMap credit uses the required wording in every language', () {
    for (final file in Directory('lib/app/l10n').listSync().whereType<File>()) {
      if (!file.path.endsWith('.arb')) continue;
      final json = jsonDecode(file.readAsStringSync()) as Map<String, dynamic>;
      expect(
        json['mapOsmFallbackBadge'],
        anyOf(isNull, '© OpenStreetMap contributors'),
        reason: file.path,
      );
    }
  });
}
