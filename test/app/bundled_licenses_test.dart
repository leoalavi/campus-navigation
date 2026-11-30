import 'package:campus_navigation/app/bootstrap/bundled_licenses.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('the bundled Pannellum viewer ships its MIT licence notice', () async {
    registerBundledLicenses();
    final entries = await LicenseRegistry.licenses.toList();
    final pannellum = entries.where((e) => e.packages.contains('Pannellum'));
    expect(pannellum, isNotEmpty);
    final text = pannellum.first.paragraphs.map((p) => p.text).join('\n');
    expect(text, contains('Matthew Petroff'));
    expect(text, contains('Permission is hereby granted'));
  });
}
