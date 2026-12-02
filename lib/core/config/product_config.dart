/// Ownership, support and legal identity for Campus Navigation.
///
/// Campus Navigation is an independent product. It is not affiliated with,
/// endorsed by, or published by any university — it displays real-world campus
/// place names the way any map app does, and nothing more is implied.
///
/// Every ownership-, support- or policy-facing string in the app reads from
/// here, so there is one place to change when contact details or the published
/// policy URL are finalised.
abstract final class ProductConfig {
  /// Public product name. Must match the store listings and the native
  /// display names (CFBundleDisplayName / android:label).
  static const String appName = 'Campus Navigation';

  /// Developers, in the order they are credited publicly.
  static const List<String> developers = [
    'Leo Alavi',
    'Mohammad Raouf Abedini',
  ];

  static String get developersLine => developers.join(' and ');

  /// Public copyright identity: the Syllabus Sync ecosystem Campus Navigation
  /// belongs to. Distinct from [developers], who are credited by name as the
  /// authors. Deliberately no legal-entity suffix (Pty Ltd, …) — none exists.
  static const String copyrightHolder = 'Syllabus Sync';

  /// Year the product was first published. Used to build the copyright line.
  static const int copyrightYear = 2026;

  static String get copyright => '© $copyrightYear $copyrightHolder';

  /// Support address shown in-app and submitted as the store support contact.
  static const String supportEmail = 'leo@leoalavi.dev';

  /// Subject pre-filled on the About screen's support mailto link, so replies
  /// arrive already identified as coming from this app.
  static const String supportEmailSubject = 'Campus Navigation Support';

  /// Secondary ecosystem attribution shown only in Settings → About.
  static const String ecosystemTitle = 'Part of the Syllabus Sync ecosystem';
  static const String ecosystemDescription =
      'Works seamlessly with Syllabus Sync through shared navigation and '
      'deep-linking.';

  /// Where the About → ecosystem row opens when tapped. Campus Navigation
  /// itself has no web app; this points at Syllabus Sync's own site, not us.
  /// The review build points this at review.syllabus-sync.app
  /// (`--dart-define=ECOSYSTEM_URL=...`).
  static const String ecosystemUrl = String.fromEnvironment(
    'ECOSYSTEM_URL',
    defaultValue: 'https://syllabus-sync.app',
  );

  /// Canonical privacy-policy URL: the ecosystem policy hosted on Syllabus
  /// Sync, opened at its Campus Navigation section. The policy is a DRAFT
  /// pending founder and legal review (Syllabus-Sync/docs/legal/REVIEW_NOTES.md);
  /// store listings must not be submitted until it is published.
  static const String privacyPolicyUrl =
      'https://www.syllabus-sync.app/privacy#campus-navigation';

  /// Credit line for the base campus map, shown on the map when set.
  ///
  /// The base map is the University's published campus map, so the wording is
  /// set by the University's written guidance, not by us. Supplied at build
  /// time (`--dart-define=CAMPUS_MAP_ATTRIBUTION=...`); empty means hidden.
  /// Provisional wording under review: "Campus map © Macquarie University."
  static const String campusMapAttribution = String.fromEnvironment(
    'CAMPUS_MAP_ATTRIBUTION',
  );

  /// Ecosystem terms of use, hosted on Syllabus Sync.
  static const String termsUrl = 'https://www.syllabus-sync.app/terms';

  static bool get isPrivacyPolicyPublished => privacyPolicyUrl.isNotEmpty;
}
