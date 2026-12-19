class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.48"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.48/dooc-darwin-arm64.tar.gz"
      sha256 "1d28515be4aa7cf8431630d4e16cc645155118862ee15747509405678bd413dd"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.48/dooc-darwin-x64.tar.gz"
      sha256 "a21c9322ccb4d942ac64b35560bf3f86dc789a0e4a21d7a8a3f1c481b982ec41"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.48/dooc-linux-arm64.tar.gz"
      sha256 "7bb087747ec6fa9ac49ad4d6a1bed28b356135a54cad8ca93fd29b2e2906712a"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.48/dooc-linux-x64.tar.gz"
      sha256 "e065f771fd0c3136f1833da14e5650d3c182d7954917b5161f8cfcbcaeb2072d"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
