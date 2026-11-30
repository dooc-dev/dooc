class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.27"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.27/dooc-darwin-arm64.tar.gz"
      sha256 "e9ceb85b4076a6c781ed4476b88de07710ca0473d06e8ae47027c176e2fc9c32"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.27/dooc-darwin-x64.tar.gz"
      sha256 "0dd0e023977e90d5593c0aeb3ca69a15960f2a727a25035bcc20f01d64ad3ce8"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.27/dooc-linux-arm64.tar.gz"
      sha256 "4b207c5f1e19399ad1df20dbc681cb495d1c75e9929b305819ea64dac730d254"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.27/dooc-linux-x64.tar.gz"
      sha256 "1777baf7382b420e6147368465621c3696be500f5a4ebe3604e805a5f468b4fe"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
