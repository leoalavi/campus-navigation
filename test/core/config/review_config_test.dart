import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:campus_navigation/core/config/review_config.dart';
import 'package:campus_navigation/features/map/domain/entities/map_renderer_type.dart';
import 'package:campus_navigation/shared/widgets/review_banner.dart';

/// Ordinary (non-review) builds pass no review defines, so every review
/// setting must keep today's behaviour by default. The review build's
/// behaviour is checked by scripts/build_review_web.sh and the review smoke
/// test in Syllabus-Sync/docs/review/SETUP_RUNBOOK.md.
void main() {
  test('defaults keep the University map and no review mode', () {
    expect(ReviewConfig.isReviewEnvironment, isFalse);
    expect(ReviewConfig.universityMapEnabled, isTrue);
    expect(
      ReviewConfig.allowedRenderer(MapRendererType.campus),
      MapRendererType.campus,
    );
    expect(
      ReviewConfig.allowedRenderer(MapRendererType.google),
      MapRendererType.google,
    );
  });

  testWidgets('the review banner is absent outside the review build', (
    tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(home: ReviewBannerFrame(child: Text('app'))),
    );
    expect(find.text('app'), findsOneWidget);
    expect(find.textContaining('review environment'), findsNothing);
  });

  test('independence statement matches the approved wording', () {
    expect(
      ReviewConfig.independenceStatement,
      contains(
        'are independently developed and are not officially affiliated with, '
        'endorsed by, or operated by Macquarie University.',
      ),
    );
  });

  test('disclaimer follows the suggested wording and the assets shown', () {
    final text = ReviewConfig.disclaimer;
    expect(text, contains('is an independent project'));
    expect(
      text,
      contains(
        'not affiliated with, endorsed by, sponsored by, or officially '
        'connected to Macquarie University or any of its subsidiaries',
      ),
    );
    expect(text, contains('© OpenStreetMap contributors'));
    // Default builds include the University map, so the map sentence is there;
    // the review build (UNIVERSITY_MAP_ENABLED=false) drops it.
    expect(
      text.contains('Campus map graphics'),
      ReviewConfig.universityMapEnabled,
    );
  });

  test('withheld-map onboarding copy never mentions the campus map image', () {
    expect(
      ReviewConfig.onboardingMapBodyWithoutCampusMap.toLowerCase(),
      isNot(contains('illustrated')),
    );
  });

  test('live departures are never hidden outside the review build', () {
    // Tests run without REVIEW_ENVIRONMENT, like the production app.
    expect(ReviewConfig.isReviewEnvironment, isFalse);
    expect(ReviewConfig.liveDeparturesAvailable, isTrue);
    expect(
      ReviewConfig.liveDeparturesUnavailableNotice,
      contains('Directions still work'),
    );
  });
}
