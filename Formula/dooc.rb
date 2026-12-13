class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.39"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.39/dooc-darwin-arm64.tar.gz"
      sha256 "41c815c5b571c4946d781ba4ecb8eacf21e874c2c4b0988714058370a7cf3d40"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.39/dooc-darwin-x64.tar.gz"
      sha256 "176361eaa9ba2f6fbfe02a2741f92258fc1cfdd3b8def5e004bae57e50755401"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.39/dooc-linux-arm64.tar.gz"
      sha256 "4a87b19d921c81b6ab95f03a2adf3e5b70882c78c1f4fb2b35bd602de5287ad1"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.39/dooc-linux-x64.tar.gz"
      sha256 "f18c07370a42950b2207c7bce57f4a67213cd973105c02795c0191052834403e"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
